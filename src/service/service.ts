import { createClient } from '@supabase/supabase-js';
import { extractGeminiText } from '../utils/geminiResponse.js';
import config from '../../config';
import { User, CatalogEntry, Enrollment, Role } from '../model';
import { extractEdgeFunctionErrorMessage } from './edgeFunctionErrors';
import { instrument, logAction, recordLogin, recordEnrollment, httpClass } from '../observability/observability.js';
import { deriveProgressSummary } from '../utils/progressSummary.js';
import { describeTemplateGenerateError } from '../utils/gitHubErrors.js';
import { listOfflineCourses } from '../utils/offlineCourseStore.js';
import { isStorageNotFound, isTransientStorageError } from '../utils/storageErrors.js';
import { withRetry } from '../utils/retry.js';
import { lookupEnrollment } from '../utils/enrollmentAccess.js';
import { fetchWithRetry } from '../utils/githubRawFetch.js';

function isOffline() {
  return typeof navigator !== 'undefined' && !navigator.onLine;
}

class Service {
  catalog: CatalogEntry[] = [];
  supabase;
  currentUserDisplayName: string | null = null;

  constructor(catalog: CatalogEntry[], supabase: any) {
    this.catalog = catalog;
    this.supabase = supabase;
  }

  /**
   * Factory method to create a Service instance.
   * Initializes the Supabase client and fetches the initial catalog.
   * @returns A new Service instance.
   */
  static async create() {
    const supabase = createClient(config.supabase.url, config.supabase.key);
    let data = [];
    if (isOffline()) {
      const cachedCatalog = (await listOfflineCourses().catch(() => [])).map((item) => item.catalogEntry).filter(Boolean);
      data = cachedCatalog;
    } else {
      try {
        const result = await supabase.from('catalog').select('id, name, title, description, gitHub, settings');
        if (result.error) throw new Error(result.error.message);
        data = result.data || [];
      } catch (error) {
        const cachedCatalog = (await listOfflineCourses().catch(() => [])).map((item) => item.catalogEntry).filter(Boolean);
        if (cachedCatalog.length === 0) throw error;
        data = cachedCatalog;
      }
    }

    const sanitizedData = (data || []).map((entry: any) => {
      if (entry?.gitHub && typeof entry.gitHub === 'object' && 'commit' in entry.gitHub) {
        const { commit, ...gitHubWithoutCommit } = entry.gitHub;
        return { ...entry, gitHub: gitHubWithoutCommit };
      }
      return entry;
    });

    return new Service(sanitizedData, supabase);
  }

  /**
   * Retrieves the current course catalog.
   * @returns An array of CatalogEntry objects.
   */
  courseCatalog(): CatalogEntry[] {
    return this.catalog;
  }

  /**
   * Retrieves a specific catalog entry by its ID.
   * @param catalogId - The ID of the catalog entry.
   * @returns The CatalogEntry if found and published, otherwise null.
   */
  catalogEntry(catalogId: string) {
    return this.catalog.find((c) => c.id === catalogId);
  }

  /**
   * Fetches available template repositories from a GitHub account.
   * @param gitHubToken - The GitHub personal access token.
   * @param gitHubAccount - The GitHub account name.
   * @returns A promise resolving to an array of repository names.
   */
  async getTemplateRepositories(gitHubToken: string, gitHubAccount: string): Promise<string[]> {
    const url = `https://api.github.com/users/${gitHubAccount}/repos?per_page=100`;
    const resp = await this.makeGitHubApiRequest(gitHubToken, url);

    if (!resp.ok) {
      const errText = await resp.text().catch(() => resp.statusText);
      throw new Error(`Failed to fetch repositories: ${resp.status} ${errText}`);
    }

    const repos = await resp.json();
    return repos.filter((repo: any) => repo.is_template).map((repo: any) => repo.name);
  }

  /**
   * Verifies if a GitHub token is valid.
   * @param gitHubToken - The GitHub personal access token.
   * @returns A promise resolving to true if valid, false otherwise.
   */
  async verifyGitHubAccount(gitHubToken: string): Promise<boolean> {
    const resp = await this.makeGitHubApiRequest(gitHubToken, 'https://api.github.com/user');
    return resp.ok;
  }

  /**
   * Creates a course repository using the default template.
   * @param catalogEntry - The catalog entry containing course details.
   * @param gitHubToken - The GitHub personal access token.
   */
  async createCourseRepoFromDefaultTemplate(catalogEntry: CatalogEntry, gitHubToken: string): Promise<void> {
    await this.createCourseRepoFromTemplate('csinstructiontemplate', 'emptycourse', catalogEntry, gitHubToken);
  }

  /**
   * Creates a course repository from a specified template.
   * @param templateOwner - The owner of the template repository.
   * @param templateRepo - The name of the template repository.
   * @param catalogEntry - The catalog entry containing course details.
   * @param gitHubToken - The GitHub personal access token.
   */
  async createCourseRepoFromTemplate(templateOwner: string, templateRepo: string, catalogEntry: CatalogEntry, gitHubToken: string): Promise<void> {
    if (!(gitHubToken && catalogEntry.gitHub && catalogEntry.gitHub.account && catalogEntry.gitHub.repository)) return;

    const targetOwner = catalogEntry.gitHub.account;
    const targetRepo = catalogEntry.gitHub.repository;
    const template = `${templateOwner}/${templateRepo}`;
    const target = `${targetOwner}/${targetRepo}`;

    let description = catalogEntry.description || 'Course repository generated from template';
    if (description.length > 300) {
      description = description.substring(0, 297) + '...';
    }

    let resp: Response;
    try {
      resp = await fetch(`https://api.github.com/repos/${template}/generate`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${gitHubToken}`,
          Accept: 'application/vnd.github.baptiste-preview+json, application/vnd.github+json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ owner: targetOwner, name: targetRepo, description, private: false }),
      });
    } catch {
      throw new Error(describeTemplateGenerateError({ status: 0, template, target }));
    }
    if (resp.status === 201) return;

    const body = await resp.text().catch(() => resp.statusText);
    // GitHub answers 404 both for a missing template and for a target the token can't write to.
    // Probe the template with the same token to tell those apart.
    let templateVisible: boolean | null = null;
    if (resp.status === 404) {
      try {
        const probe = await this.makeGitHubApiRequest(gitHubToken, `https://api.github.com/repos/${template}`);
        templateVisible = probe.ok ? true : probe.status === 404 ? false : null;
      } catch {
        templateVisible = null;
      }
    }
    const error: any = new Error(
      describeTemplateGenerateError({
        status: resp.status,
        body,
        template,
        target,
        templateVisible,
        rateLimited: resp.headers.get('x-ratelimit-remaining') === '0',
      }),
    );
    error.status = resp.status;
    error.gitHubResponse = body;
    throw error;
  }

  /**
   * Creates a new catalog entry and assigns the editor role to the creator.
   * @param editor - The user creating the entry.
   * @param catalogEntry - The catalog entry to create.
   * @param gitHubToken - The GitHub personal access token.
   * @returns The created CatalogEntry.
   */
  async createCatalogEntry(editor: User, catalogEntry: CatalogEntry, gitHubToken: string): Promise<CatalogEntry> {
    catalogEntry.settings = catalogEntry.settings || { state: 'unpublished', deleteProtected: false };
    await this.saveCatalogEntry(catalogEntry);
    await this.addUserRole(editor, 'editor', catalogEntry.id, { gitHubToken });

    return catalogEntry;
  }

  /**
   * Saves or updates a catalog entry in the database.
   * @param catalogEntry - The catalog entry to save.
   */
  async saveCatalogEntry(catalogEntry: CatalogEntry): Promise<void> {
    delete catalogEntry.links;

    if (catalogEntry.gitHub && typeof catalogEntry.gitHub === 'object' && 'commit' in catalogEntry.gitHub) {
      const { commit, ...gitHubWithoutCommit } = catalogEntry.gitHub as any;
      catalogEntry.gitHub = gitHubWithoutCommit;
    }

    const { data, error } = await this.supabase.from('catalog').upsert(catalogEntry).select('id').single();
    if (error) {
      throw new Error(error.message);
    }
    catalogEntry.id = data.id;

    const index = this.catalog.findIndex((c) => c.id === catalogEntry.id);
    if (index !== -1) {
      this.catalog[index] = { ...this.catalog[index], ...catalogEntry };
    } else {
      this.catalog.push(catalogEntry);
    }
  }

  async searchCourse(courseId: string, query: string): Promise<any[]> {
    const { data, error } = await this.supabase.rpc('search_topics', { search_query: query, target_catalog_id: courseId });
    if (error) {
      throw new Error(error.message);
    }

    return data || [];
  }

  async indexCourse(courseId: string, topics: { id: string; content: string }[]): Promise<void> {
    const insertData = topics.map((t) => ({
      id: t.id,
      content: t.content,
      catalogId: courseId,
    }));
    const { error } = await this.supabase.from('topic').upsert(insertData, {
      onConflict: 'id',
      ignoreDuplicates: false,
    });

    if (error) {
      throw new Error(`Error indexing course ${courseId}: ${error.message}`);
    }
  }

  /**
   * Deletes a course from the catalog and its associated GitHub repository.
   * @param user - The user requesting the deletion.
   * @param catalogEntry - The catalog entry to delete.
   */
  async deleteCourse(user: User, catalogEntry: CatalogEntry): Promise<void> {
    const token = user.getSetting('gitHubToken', catalogEntry.id);
    if (token) {
      const deleteResp = await this.makeGitHubApiRequest(token, `https://api.github.com/repos/${catalogEntry.gitHub?.account}/${catalogEntry.gitHub?.repository}`, 'DELETE');
      if (!deleteResp.ok) {
        const errText = await deleteResp.text().catch(() => deleteResp.statusText);
        throw new Error(`Failed to delete course: ${deleteResp.status} ${errText}`);
      }

      const { error } = await this.supabase.from('catalog').delete().eq('id', catalogEntry.id);
      if (error) {
        throw new Error(error.message);
      }

      this.catalog = this.catalog.filter((c) => c.id !== catalogEntry.id);
    }
  }

  /**
   * Retrieves the currently logged-in user.
   * @returns The current User object or null if not logged in.
   */
  async currentUser(): Promise<User | null> {
    const session = await this.supabase.auth.getSession();
    if (session.data.session?.user) {
      const authUser = session.data.session.user;
      const createOfflineUser = () => new User({
        id: authUser.id,
        name: authUser.user_metadata?.name || authUser.email?.split('@')[0] || 'Learner',
        email: authUser.email || '',
        settings: {},
        roles: [],
      });
      if (isOffline()) {
        const userId = authUser.id;
        const packages = await listOfflineCourses().catch(() => []);
        return packages.some((item) => item.ownerId === userId)
          ? createOfflineUser()
          : null;
      }
      try {
        return await this._loadUser({ id: authUser.id });
      } catch {
        const packages = await listOfflineCourses().catch(() => []);
        if (packages.some((item) => item.ownerId === authUser.id)) {
          return createOfflineUser();
        }
        if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
        await this.supabase.auth.signOut();
      }
    }
    return null;
  }

  /**
   * Retrieves all users from the database.
   * @returns An array of User objects.
   */
  async getAllUsers(): Promise<User[]> {
    const { data, error } = await this.supabase.from('user').select('id, name, email, settings');
    if (error) {
      throw new Error(error.message);
    }

    const users: User[] = [];
    for (const item of data) {
      const user = new User({ ...item, roles: await this._loadUserRoles({ id: item.id }) });
      users.push(user);
    }
    return users;
  }

  /**
   * Retrieves users who have editor access for a specific course.
   * @param courseId - The course ID to load editor users for.
   * @returns An array of User objects with editor roles loaded.
   */
  async getEditorsForCourse(courseId: string): Promise<User[]> {
    const { data: roleData, error: roleError } = await this.supabase.from('role').select('user, right, object, settings').eq('right', 'editor').eq('object', courseId);
    if (roleError) {
      throw new Error(roleError.message);
    }

    if (!roleData || roleData.length === 0) {
      return [];
    }

    const userIds = roleData.map((role: any) => role.user);
    const { data: userData, error: userError } = await this.supabase.from('user').select('id, name, email, settings').in('id', userIds);
    if (userError) {
      throw new Error(userError.message);
    }

    const rolesByUser = new Map<string, Role[]>();
    for (const role of roleData) {
      if (!rolesByUser.has(role.user)) {
        rolesByUser.set(role.user, []);
      }
      rolesByUser.get(role.user)?.push(role);
    }

    const users: User[] = [];
    for (const item of userData || []) {
      const roles = rolesByUser.get(item.id) || [];
      users.push(new User({ ...item, roles }));
    }

    return users;
  }

  /**
   * Retrieves users who have mentor access for a specific course.
   * @param courseId - The ID of the course to load mentor users for.
   * @returns An array of User objects with mentor roles loaded.
   */
  async getMentorsForCourse(courseId: string): Promise<User[]> {
    const { data: roleData, error: roleError } = await this.supabase.from('role').select('user, right, object, settings').eq('right', 'mentor').eq('object', courseId);
    if (roleError) {
      throw new Error(roleError.message);
    }

    if (!roleData || roleData.length === 0) {
      return [];
    }

    const userIds = roleData.map((role: any) => role.user);
    const { data: userData, error: userError } = await this.supabase.from('user').select('id, name, email, settings').in('id', userIds);
    if (userError) {
      throw new Error(userError.message);
    }

    const rolesByUser = new Map<string, Role[]>();
    for (const role of roleData) {
      if (!rolesByUser.has(role.user)) {
        rolesByUser.set(role.user, []);
      }
      rolesByUser.get(role.user)?.push(role);
    }

    const users: User[] = [];
    for (const item of userData || []) {
      const roles = rolesByUser.get(item.id) || [];
      users.push(new User({ ...item, roles }));
    }

    return users;
  }

  /**
   * Retrieves users currently enrolled in a specific course.
   * @param courseId - The course ID to load enrolled users for.
   * @returns An array of User objects for enrolled learners.
   */
  async getEnrolledUsersForCourse(courseId: string): Promise<User[]> {
    const { data: enrollmentData, error: enrollmentError } = await this.supabase.from('enrollment').select('learnerId').eq('catalogId', courseId);
    if (enrollmentError) {
      throw new Error(enrollmentError.message);
    }

    if (!enrollmentData || enrollmentData.length === 0) {
      return [];
    }

    const learnerIds = [...new Set(enrollmentData.map((entry: any) => entry.learnerId))];
    const { data: userData, error: userError } = await this.supabase.from('user').select('id, name, email, settings').in('id', learnerIds);
    if (userError) {
      throw new Error(userError.message);
    }

    return (userData || []).map((item: any) => new User({ ...item, roles: [] }));
  }

  /**
   * Searches users by name or email.
   * @param query - The text to search for.
   * @param limit - Maximum number of results to return.
   * @returns An array of matching User objects.
   */
  // Name/email for one user (e.g. the learner named by an `?observe=` link); null when not readable.
  async getUserSummary(id: string): Promise<{ id: string; name: string; email: string } | null> {
    const { data, error } = await this.supabase.from('user').select('id, name, email').eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    return data || null;
  }

  async searchUsers(query: string, limit = 20): Promise<User[]> {
    const trimmed = query.trim();
    if (!trimmed) {
      return [];
    }

    const like = `%${trimmed}%`;
    const { data, error } = await this.supabase.from('user').select('id, name, email, settings').or(`name.ilike.${like},email.ilike.${like}`).limit(limit);
    if (error) {
      throw new Error(error.message);
    }

    return (data || []).map((item: any) => new User({ ...item, roles: [] }));
  }

  /**
   * Adds a role to a user.
   * @param user - The user to assign the role to.
   * @param right - The right/permission to grant.
   * @param objectId - The object ID the right applies to (nullable).
   * @param settings - Additional settings for the role.
   * @returns The updated User object.
   */
  async addUserRole(user: User, right: string, objectId: string | null, settings: any = {}): Promise<User> {
    const newRole: Role = {
      user: user.id,
      right,
      object: objectId,
      settings,
    };
    const { error } = await this.supabase.from('role').insert(newRole);
    if (error) {
      throw new Error(error.message);
    }
    return new User({ ...user, roles: [newRole, ...(user.roles || [])] });
  }

  /**
   * Removes a role from a user.
   * @param user - The user to remove the role from.
   * @param right - The right/permission to remove.
   * @param objectId - The object ID the right applies to (nullable).
   */
  async removeUserRole(user: User, right: string, objectId: string | null): Promise<void> {
    let query = this.supabase.from('role').delete().eq('user', user.id).eq('right', right);
    query = objectId === null ? query.is('object', null) : query.eq('object', objectId);
    const { error } = await query;

    if (error) {
      throw new Error(error.message);
    }
  }

  /**
   * Updates settings for a specific user role.
   * @param user - The user whose role settings are being updated.
   * @param right - The right/permission of the role.
   * @param objectId - The object ID the right applies to.
   * @param settings - The new settings to apply.
   */
  async updateUserRoleSettings(user: User, right: string, objectId: string, settings: object): Promise<void> {
    const role = user.getRole(right, objectId);
    if (role) {
      role.settings = { ...role.settings, ...settings };
      let query = this.supabase.from('role').update({ settings: role.settings }).eq('user', role.user);

      query = role.object === null ? query.is('object', null) : query.eq('object', role.object);
      query = query.eq('right', role.right);
      const { error } = await query;
      if (error) {
        throw new Error(error.message);
      }
    }
  }

  /**
   * Sends a one-time passcode (OTP) to the user's email.

   */
  async requestOtp(email: string, shouldCreateUser: boolean, nameParts?: { givenName: string; lastName: string } | null): Promise<void> {
    const trimmedEmail = String(email || '').trim();
    const options: any = { shouldCreateUser };
    if (shouldCreateUser) {
      const givenName = String(nameParts?.givenName || '').trim();
      const lastName = String(nameParts?.lastName || '').trim();
      if (!givenName || !lastName) {
        throw new Error('Given name and last name are required to create an account.');
      }
      options.data = { name: `${givenName} ${lastName}`, given_name: givenName, family_name: lastName };
    }
    const { error } = await this.supabase.auth.signInWithOtp({ email: trimmedEmail, options });
    if (error) {
      throw new Error(error.message);
    }
  }

  /**
   * Verifies a one-time passcode (OTP) for the user's email.
   */
  async verifyOtp(email: string, token: string): Promise<User | null> {
    const { data, error } = await this.supabase.auth.verifyOtp({ email, token, type: 'email' });
    if (error || !data.user) {
      // Failures are recorded at the login UI boundary (login.jsx) so they also cover requestOtp
      // (bad email / signups-not-allowed) failures that never reach verifyOtp.
      throw new Error(error?.message || 'Unable to verify code');
    }
    await this._ensureUserRecord(data.user, { email, name: data.user.user_metadata?.name });
    const loaded = await this._loadUser({ id: data.user.id });
    recordLogin('success', loaded);
    return loaded;
  }

  /**
   * Updates the signed-in user's profile.
   * - `name` is written to both Supabase Auth user_metadata and the public.user row.
   * - `email` is sent to Supabase Auth via updateUser(); Supabase emails a confirmation
   *   link to the new address and only swaps auth.users.email after the user clicks it.
   *   public.user.email is left alone and will sync on the next login via _ensureUserRecord.
   */
  async updateUserProfile({ name, email }: { name?: string; email?: string }): Promise<{ user: User | null; emailConfirmationPending: boolean }> {
    const trimmedName = typeof name === 'string' ? name.trim() : undefined;
    const trimmedEmail = typeof email === 'string' ? email.trim() : undefined;

    const { data: sessionData, error: sessionError } = await this.supabase.auth.getUser();
    if (sessionError || !sessionData?.user) {
      throw new Error(sessionError?.message || 'Not signed in.');
    }
    const userId = sessionData.user.id;
    const currentEmail = String(sessionData.user.email || '').toLowerCase();

    let emailConfirmationPending = false;

    if (trimmedName) {
      const { error: metaError } = await this.supabase.auth.updateUser({ data: { name: trimmedName } });
      if (metaError) throw new Error(metaError.message);

      const { error: publicError } = await this.supabase.from('user').update({ name: trimmedName }).eq('id', userId);
      if (publicError) throw new Error(publicError.message);
    }

    if (trimmedEmail && trimmedEmail.toLowerCase() !== currentEmail) {
      const emailRedirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
      const { error: emailError } = await this.supabase.auth.updateUser({ email: trimmedEmail }, emailRedirectTo ? { emailRedirectTo } : undefined);
      if (emailError) throw new Error(emailError.message);
      emailConfirmationPending = true;
    }

    const refreshed = await this._loadUser({ id: userId });
    if (refreshed && trimmedName) {
      refreshed.name = trimmedName;
    }
    return { user: refreshed, emailConfirmationPending };
  }

  // TEMPORARY debug backdoor — paired with the `loginas` edge function and the
  // "Login as user (debug)" item in the AppBar user menu. Delete all three when done.
  async impersonateLogin(targetEmail: string): Promise<User | null> {
    const { data, error } = await this.invokeEdge('loginas', { body: { email: targetEmail } });
    if (error) {
      throw new Error(extractEdgeFunctionErrorMessage(error) || error.message);
    }
    if (!data?.token || !data?.email) {
      throw new Error(data?.error || 'Impersonation failed: no token returned.');
    }
    return this.verifyOtp(data.email, data.token);
  }

  /**
   * Logs out the current user.
   */
  async logout() {
    this.currentUserDisplayName = null;
    localStorage.clear();
    await this.supabase.auth.signOut();
  }

  /**
   * Deletes a user account.
   * @param user - The user to delete.
   */
  async deleteUser(user: User): Promise<void> {
    const { error } = await this.supabase.from('user').delete().eq('id', user.id);
    if (error) {
      throw new Error(error.message);
    }
  }

  /**
   * Retrieves enrollment UI settings for a course.
   * @param courseId - The ID of the course.
   * @returns The UI settings object.
   */
  getEnrollmentUiSettings(courseId: string | undefined) {
    const defaultEnrollmentSettings = { tocIndexes: [0], sidebarVisible: 'split', sidebarWidth: 300, currentTopic: null, selectedSidebarTab: 'topics' };

    if (courseId) {
      const settings = localStorage.getItem(`uiSettings-${courseId}`);
      if (settings) {
        return JSON.parse(settings);
      } else {
        localStorage.setItem(`uiSettings-${courseId}`, JSON.stringify(defaultEnrollmentSettings));
      }
    }
    return defaultEnrollmentSettings;
  }

  /**
   * Saves UI settings for a course enrollment.
   * @param courseId - The ID of the course.
   * @param updatedSettings - The new settings to merge.
   * @returns The updated settings object.
   */
  saveEnrollmentUiSettings(courseId: string, updatedSettings: object) {
    const settings = { ...this.getEnrollmentUiSettings(courseId), ...updatedSettings };
    localStorage.setItem(`uiSettings-${courseId}`, JSON.stringify(settings));
    return settings;
  }

  /**
   * Retrieves the current enrollment for a learner based on the last accessed course.
   * @param learnerId - The learner's user ID.
   * @returns The Enrollment object or null if not found.
   */
  async currentEnrollment(learnerId: string): Promise<Enrollment | null> {
    if (isOffline()) return null;
    const currentCourse = localStorage.getItem('currentCourse');
    if (currentCourse) {
      return this.enrollment(learnerId, currentCourse);
    }
    return null;
  }

  /**
   * Retrieves all enrollments for a learner.
   * @param learnerId - The learner's user ID.
   * @returns A Map where keys are catalog IDs and values are Enrollment objects.
   */
  async enrollments(learnerId: string): Promise<Map<string, Enrollment>> {
    if (isOffline()) return new Map();
    const { data, error } = await this.supabase.from('enrollment').select('id, catalogId, learnerId, settings, progress, sectionId').eq('learnerId', learnerId);

    if (error) {
      throw new Error(error.message);
    }

    const result = new Map<string, Enrollment>();
    data.forEach((item: any) => {
      const entry = this.catalogEntry(item.catalogId);
      if (entry) {
        result.set(item.catalogId, { ...item, catalogEntry: entry });
      }
    });

    return result;
  }

  /**
   * Retrieves all enrollments for a specific course catalog.
   * @param catalogId - The ID of the catalog entry.
   * @returns An array of enrollment records.
   */
  async allEnrollments(catalogId: string): Promise<any> {
    if (isOffline()) return [];
    const { data, error } = await this.supabase.from('enrollment').select('id, catalogId, learnerId, settings, progress, sectionId').eq('catalogId', catalogId);

    if (error) {
      throw new Error(error.message);
    }

    return data;
  }

  /**
   * Retrieves a specific enrollment for a learner in a course.
   * @param learnerId - The learner's user ID.
   * @param catalogId - The course catalog ID.
   * @returns The Enrollment object or null if not found.
   */
  async enrollment(learnerId: string, catalogId: string): Promise<Enrollment | null> {
    if (isOffline()) return null;
    // Resolves null only when the learner is not enrolled; a failed lookup (after one retry) throws
    // EnrollmentLookupError. It used to return null on any error, so a transient failure loaded the
    // classroom as "not enrolled" and that session's progress was written without an enrollment.
    const row = await lookupEnrollment({
      getSession: () => this.supabase.auth.getSession(),
      queryEnrollments: () => this.supabase.from('enrollment').select('id, catalogId, learnerId, settings, progress, sectionId, createdAt').eq('learnerId', learnerId).eq('catalogId', catalogId).order('createdAt', { ascending: true }),
    });
    return row ? { ...row, catalogEntry: this.catalogEntry(catalogId) } : null;
  }

  /**
   * Retrieves the sections defined for a course (Term/Schedule/Section model). Publicly readable;
   * used to resolve a learner's schedule and for staff section filtering.
   * @param catalogId - The course catalog ID.
   */
  async getCourseSections(catalogId: string): Promise<any[]> {
    if (isOffline()) return [];
    const { data, error } = await this.supabase.from('section').select('id, catalogId, termId, scheduleId, title, state, attendanceEnabled, legacyFileId, createdAt').eq('catalogId', catalogId).order('createdAt', { ascending: true });
    if (error) throw new Error(error.message);
    return data || [];
  }

  /**
   * Retrieves the schedules defined for a course (Term/Schedule/Section model). Publicly readable.
   * @param catalogId - The course catalog ID.
   */
  async getCourseSchedules(catalogId: string): Promise<any[]> {
    if (isOffline()) return [];
    const { data, error } = await this.supabase.from('schedule').select('id, catalogId, termId, title, state, startDate, endDate, contentPath, legacyFileId, createdAt').eq('catalogId', catalogId).order('createdAt', { ascending: true });
    if (error) throw new Error(error.message);
    return data || [];
  }

  /**
   * Assigns an enrollment to a section. RLS restricts this to course editors/root (and a learner
   * for their own enrollment at enroll time). Immutability enforcement is a later phase.
   * @param enrollmentId - The enrollment ID.
   * @param sectionId - The section ID, or null to clear.
   */
  async setEnrollmentSection(enrollmentId: string, sectionId: string | null): Promise<void> {
    const { error } = await this.supabase.from('enrollment').update({ sectionId }).eq('id', enrollmentId);
    if (error) throw new Error(error.message);
  }

  /**
   * Persists the (already-merged) settings blob on an enrollment row. A learner may update their own
   * enrollment (RLS "User manage self"), so this backs per-course learner preferences such as the
   * pulse-reminder opt-out.
   */
  async setEnrollmentSettings(enrollmentId: string, settings: object): Promise<void> {
    const { error } = await this.supabase.from('enrollment').update({ settings }).eq('id', enrollmentId);
    if (error) throw new Error(error.message);
  }

  // ---- Term / Schedule / Section management (editor/root, enforced by RLS). ----

  async getPulses(catalogId: string, termId: string, targetType?: string, targetId?: string): Promise<any[]> {
    let query = this.supabase.from('pulse').select('*').eq('catalogId', catalogId).eq('termId', termId).order('createdAt', { ascending: false });
    if (targetType) query = query.eq('targetType', targetType);
    if (targetId) query = query.eq('targetId', targetId);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    // Derive the display number from creation order (callers always scope to one target): newest
    // first, so the oldest pulse is "Pulse 1". No stored number means no number-sequencing RPC.
    const rows = data || [];
    return rows.map((row, i) => ({ ...row, pulseNumber: rows.length - i }));
  }

  /**
   * The latest learner-target pulse for each of the given enrollments, keyed by `enrollmentId`.
   * One round trip (newest-first, deduped client-side); RLS limits the rows to pulses the caller may
   * read (a learner sees only their own). Used to surface a pulse summary on the dashboard cards.
   */
  async getLatestLearnerPulses(enrollmentIds: string[]): Promise<Map<string, any>> {
    const ids = (enrollmentIds || []).filter(Boolean);
    if (ids.length === 0) return new Map();
    const { data, error } = await this.supabase.from('pulse').select('id, enrollmentId, catalogId, termId, pulseType, markdown, createdAt').eq('targetType', 'learner').in('enrollmentId', ids).order('createdAt', { ascending: false });
    if (error) throw new Error(error.message);
    const latest = new Map<string, any>();
    for (const row of data || []) {
      if (row.enrollmentId && !latest.has(row.enrollmentId)) latest.set(row.enrollmentId, row);
    }
    return latest;
  }

  async createPulse(values: { catalogId: string; termId: string; targetType: string; targetId: string; enrollmentId?: string | null; pulseType?: 'pulse' | 'feedback'; markdown: string; createdBy: string }): Promise<any> {
    const { data, error } = await this.supabase
      .from('pulse')
      .insert([{ ...values, pulseType: values.pulseType || 'pulse' }])
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  }

  async updatePulse(pulseId: string, markdown: string): Promise<any> {
    const { data, error } = await this.supabase.from('pulse').update({ markdown }).eq('id', pulseId).select().single();
    if (error) throw new Error(error.message);
    return data;
  }

  /** Terms defined for a course, oldest first. */
  async getCourseTerms(catalogId: string): Promise<any[]> {
    if (isOffline()) return [];
    const { data, error } = await this.supabase.from('term').select('id, catalogId, title, startDate, endDate, createdAt').eq('catalogId', catalogId).order('createdAt', { ascending: true });
    if (error) throw new Error(error.message);
    return data || [];
  }

  async createTerm(catalogId: string, values: { title?: string; startDate?: string | null; endDate?: string | null }): Promise<any> {
    const { data, error } = await this.supabase
      .from('term')
      .insert([{ catalogId, title: values.title || null, startDate: values.startDate || null, endDate: values.endDate || null }])
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  }

  async updateTerm(id: string, patch: Record<string, any>): Promise<void> {
    const { error } = await this.supabase.from('term').update(patch).eq('id', id);
    if (error) throw new Error(error.message);
  }

  /** Inserts a schedule row (the markdown content lives in GitHub at contentPath). */
  async createScheduleRow(catalogId: string, values: { termId?: string | null; title?: string; state?: string; startDate?: string | null; endDate?: string | null; contentPath?: string | null }): Promise<any> {
    const { data, error } = await this.supabase
      .from('schedule')
      .insert([{ catalogId, termId: values.termId || null, title: values.title || null, state: values.state || 'published', startDate: values.startDate || null, endDate: values.endDate || null, contentPath: values.contentPath || null }])
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  }

  async updateScheduleRow(id: string, patch: Record<string, any>): Promise<void> {
    const { error } = await this.supabase.from('schedule').update(patch).eq('id', id);
    if (error) throw new Error(error.message);
  }

  /** Deletes a schedule row. Callers gate on the schedule not being referenced by any section. */
  async deleteScheduleRow(id: string): Promise<void> {
    const { error } = await this.supabase.from('schedule').delete().eq('id', id);
    if (error) throw new Error(error.message);
  }

  async createSection(catalogId: string, values: { termId?: string | null; scheduleId?: string | null; title?: string; state?: string; attendanceEnabled?: boolean }): Promise<any> {
    const { data, error } = await this.supabase
      .from('section')
      .insert([{ catalogId, termId: values.termId || null, scheduleId: values.scheduleId || null, title: values.title || null, state: values.state || 'active', attendanceEnabled: values.attendanceEnabled || false }])
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  }

  async updateSection(id: string, patch: Record<string, any>): Promise<void> {
    const { error } = await this.supabase.from('section').update(patch).eq('id', id);
    if (error) throw new Error(error.message);
  }

  /** Deletes a section. Enrollments/attendance referencing it are set null by the FK (callers gate on 0 learners). */
  async deleteSection(id: string): Promise<void> {
    const { error } = await this.supabase.from('section').delete().eq('id', id);
    if (error) throw new Error(error.message);
  }

  /**
   * Deletes a term and its sections (section.termId cascades). Schedules are first detached
   * (termId -> null) so they are NOT cascade-deleted - schedules are managed independently and
   * may back sections in other terms. Callers gate on the term having no learners in any section.
   */
  async deleteTerm(id: string): Promise<void> {
    const { error: detachError } = await this.supabase.from('schedule').update({ termId: null }).eq('termId', id);
    if (detachError) throw new Error(detachError.message);
    const { error } = await this.supabase.from('term').delete().eq('id', id);
    if (error) throw new Error(error.message);
  }

  /**
   * Sets the current course in local storage.
   * @param catalogId - The course catalog ID.
   */
  setCourseUiSettings(catalogId: string): void {
    localStorage.setItem('currentCourse', catalogId);
  }

  /**
   * Removes the current course from local storage.
   */
  removeCourseUiSettings(): void {
    localStorage.removeItem('currentCourse');
  }

  /**
   * Creates a new enrollment for a learner.
   * @param learnerId - The learner's user ID.
   * @param catalogEntry - The course catalog entry.
   * @returns The created Enrollment object.
   */
  async createEnrollment(learnerId: string, catalogEntry: CatalogEntry, settings: Record<string, any> = {}, sectionId: string | null = null, { autoAssignSection = true }: { autoAssignSection?: boolean } = {}): Promise<Enrollment> {
    // The caller may pass an explicit section (the enrollment picker, for multi-section courses).
    // Otherwise, when the course has exactly one section, enroll into it so the learner's schedule
    // resolves from their section. Zero sections (schedule-less) leaves sectionId null (fallback).
    // `autoAssignSection: false` enrolls without a section on purpose — course staff (root/editor/
    // mentor) may join a course without being placed in any section's roster.
    let resolvedSectionId: string | null = sectionId || null;
    if (!resolvedSectionId && autoAssignSection) {
      try {
        const { data: sections } = await this.supabase.from('section').select('id').eq('catalogId', catalogEntry.id).limit(2);
        if (Array.isArray(sections) && sections.length === 1) {
          resolvedSectionId = sections[0].id;
        }
      } catch {
        // Leave sectionId null on any failure - the dual-read fallback still resolves a schedule.
      }
    }

    const insertRow: Record<string, any> = {
      catalogId: catalogEntry.id,
      learnerId,
      settings,
      progress: { mastery: 0 },
    };
    if (resolvedSectionId) {
      insertRow.sectionId = resolvedSectionId;
    }

    const { data, error } = await this.supabase.from('enrollment').insert([insertRow]).select().single();

    if (error) {
      throw new Error(error.message);
    }

    logAction('enroll', { courseId: catalogEntry.id, learnerId, sectionId: resolvedSectionId });
    recordEnrollment(catalogEntry.title || catalogEntry.name);

    return { ...data, catalogEntry };
  }

  /**
   * Saves or updates an enrollment.
   * @param enrollment - The enrollment object to save.
   */
  async saveEnrollment(enrollment: Enrollment) {
    const { catalogEntry: catalogEntry, ...enrollmentData } = enrollment;
    const { error } = await this.supabase.from('enrollment').upsert(enrollmentData);
    if (error) {
      throw new Error(error.message);
    }
  }

  /**
   * Deletes an enrollment.
   * @param enrollment - The enrollment to delete.
   */
  async deleteEnrollment(enrollment: Enrollment, progressSummary?: { mastery: number; lastActivityAt: string | null; totalTimeSpent: number }): Promise<void> {
    const { error } = await this.supabase.from('enrollment').delete().eq('id', enrollment.id);
    if (error) {
      throw new Error(error.message);
    }
    // Snapshot the learner's final progress at unenroll time for the log. Accurate mastery needs the
    // course structure, which the service layer doesn't have, so prefer the caller's course-derived
    // summary; the cached-rollup fallback (course = null) reads progress.mastery, which is often
    // stale/0 since mastery moved to runtime derivation. See src/utils/progressSummary.js.
    const summary = progressSummary || deriveProgressSummary(enrollment.progress, null);
    logAction('unenroll', {
      courseId: enrollment.catalogId,
      learnerId: enrollment.learnerId,
      mastery: summary.mastery,
      lastActivityAt: summary.lastActivityAt,
      totalTimeSpent: summary.totalTimeSpent,
    });
  }

  /**
   * Adds a progress record for a user.
   * @param userId - The user ID.
   * @param catalogId - The course catalog ID.
   * @param enrollmentId - The enrollment ID.
   * @param topicId - The topic ID.
   * @param interactionId - The activity ID.
   * @param type - The type of progress (default: 'instructionView').
   * @param duration - Duration spent in seconds (default: 0).
   * @param details - Additional details object.
   * @param createdAt - Timestamp of the progress.
   */
  async addProgress(userId: string, catalogId: string, enrollmentId: string, topicId: string, interactionId: string, type: string = 'instructionView', duration: number = 0, details: object = {}): Promise<any> {
    const progressData: any = {
      userId,
      catalogId,
      enrollmentId,
      topicId,
      interactionId,
      type,
      duration,
      details,
    };

    const { data, error } = await this.supabase.from('progress').insert([progressData]).select().single();
    if (error) {
      throw new Error(error.message);
    }
    return data;
  }

  /**
   * Deletes a learner's own note (a `type='note'` progress row). RLS permits a learner to delete only
   * their own note rows, so an id for another user's row or a non-note type simply affects nothing.
   */
  async deleteNote(noteId: string): Promise<void> {
    const { error } = await this.supabase.from('progress').delete().eq('id', noteId).eq('type', 'note');
    if (error) {
      throw new Error(error.message);
    }
  }

  /**
   * Opens a new attendance session (closing any open one) and returns it, including its code.
   * Only course staff may open attendance.
   * @param catalogId - The course catalog ID.
   * @param questions - Questions to ask when learners check in: [{ id, type, prompt, choices }].
   */
  async openAttendance(catalogId: string, sectionId: string, questions: object[] = []): Promise<any> {
    const { data, error } = await this.supabase.rpc('open_attendance', { p_catalog_id: catalogId, p_section_id: sectionId, p_questions: questions });
    if (error) {
      throw new Error(error.message);
    }
    return data;
  }

  /**
   * Enables or disables attendance for a section. RLS restricts this to course editors/root.
   * @param sectionId - The section ID.
   * @param enabled - Whether attendance is enabled for the section.
   */
  async setSectionAttendanceEnabled(sectionId: string, enabled: boolean): Promise<void> {
    const { error } = await this.supabase.from('section').update({ attendanceEnabled: enabled }).eq('id', sectionId);
    if (error) {
      throw new Error(error.message);
    }
  }

  /**
   * Closes an attendance session.
   * @param sessionId - The attendance session ID.
   */
  async closeAttendance(sessionId: string): Promise<any> {
    const { data, error } = await this.supabase.rpc('close_attendance', { p_session_id: sessionId });
    if (error) {
      throw new Error(error.message);
    }
    return data;
  }

  /**
   * Returns the course's open attendance session (including its code), or null. Only readable
   * by course staff.
   * @param catalogId - The course catalog ID.
   */
  async getOpenAttendance(catalogId: string, sectionId: string): Promise<any> {
    const { data, error } = await this.supabase.from('attendance').select('*').eq('catalogId', catalogId).eq('sectionId', sectionId).is('closedAt', null).maybeSingle();
    if (error) {
      throw new Error(error.message);
    }
    return data;
  }

  /**
   * Records the current user's attendance for the course's open session.
   * @param catalogId - The course catalog ID.
   * @param code - The 4 digit attendance code.
   * @param answers - Answers keyed by question id, or null if not yet answered.
   * @returns { status: 'recorded' | 'alreadyRecorded' | 'questions', sessionId, attended?, questions? }
   */
  async recordAttendance(catalogId: string, code: string, answers: object | null = null): Promise<any> {
    const { data, error } = await this.supabase.rpc('record_attendance', { p_catalog_id: catalogId, p_code: code, p_answers: answers });
    if (error) {
      throw new Error(error.message);
    }
    return data;
  }

  /**
   * Returns the course's attendance sessions (without codes) and the enrolled learner count. Course
   * staff are never counted (attendance is for learners only; decided in the database).
   * @param catalogId - The course catalog ID.
   * @returns { enrolledCount, sessions: [{ id, openedAt, closedAt, questions, attendeeCount, answerTally }] }
   *          answerTally is { [questionId]: { [choice]: count } } for charting the question results.
   */
  async getAttendanceSessions(catalogId: string, sectionId: string | null = null): Promise<{ enrolledCount: number; sessions: any[] }> {
    const { data, error } = await this.supabase.rpc('attendance_sessions', { p_catalog_id: catalogId, p_section_id: sectionId });
    if (error) {
      throw new Error(error.message);
    }
    return { enrolledCount: data?.enrolledCount || 0, sessions: data?.sessions || [] };
  }

  async recordProgress(params: { catalogId: string; enrollmentId: string; topicId: string; interactionId?: string | null; type?: string; duration?: number; details?: object; cacheUpdate?: object; insertProgress?: boolean }): Promise<any> {
    const { data, error } = await this.invokeEdge('progressrecord', {
      body: params,
    });

    if (error) {
      const edgeMessage = await extractEdgeFunctionErrorMessage(error, data);
      throw new Error(edgeMessage || error.message);
    }

    return data;
  }

  async uploadSubmissionFile(enrollmentId: string, interactionId: string, file: File): Promise<{ storagePath: string; size: number; type: string }> {
    const safeName =
      String(file.name || 'file')
        .replace(/[^\w.\-]+/g, '_')
        .slice(0, 80) || 'file';
    const storagePath = `enrollments/${enrollmentId}/interactions/${interactionId}/${crypto.randomUUID()}_${safeName}`;
    const { error } = await this.supabase.storage.from('submissions').upload(storagePath, file, {
      contentType: file.type,
      upsert: false,
    });
    if (error) throw new Error(error.message);
    return { storagePath, size: file.size, type: file.type };
  }

  async listSubmissionFolder(enrollmentId: string, interactionId: string): Promise<string[]> {
    const prefix = `enrollments/${enrollmentId}/interactions/${interactionId}`;
    const { data, error } = await this.supabase.storage.from('submissions').list(prefix, { limit: 100 });
    if (error) throw new Error(error.message);
    return (data || []).map((entry: { name: string }) => `${prefix}/${entry.name}`);
  }

  async removeSubmissionFiles(paths: string[]): Promise<void> {
    if (!paths || paths.length === 0) return;
    const { error } = await this.supabase.storage.from('submissions').remove(paths);
    if (error) throw new Error(error.message);
  }

  async getSubmissionFileUrl(storagePath: string): Promise<string> {
    const { data, error } = await this.supabase.storage.from('submissions').createSignedUrl(storagePath, 3600);
    if (error) throw new Error(error.message);
    return data?.signedUrl || '';
  }

  // Retries a brief network drop or server hiccup (isTransientStorageError) before giving up, so a
  // momentary connection loss doesn't fail the learner's save. The Supabase error rides along as
  // `cause` so callers can still tell what kind of failure it was.
  private async topicStateUpload(path: string, data: object): Promise<void> {
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    await withRetry(
      async () => {
        const { error } = await this.supabase.storage.from('dra-state').upload(path, blob, { upsert: true, contentType: 'application/json' });
        if (error) throw Object.assign(new Error(error.message || 'Failed to save state'), { cause: error });
      },
      { shouldRetry: isTransientStorageError },
    );
  }

  private async topicStateDownload(path: string): Promise<any | null> {
    const { data, error } = await this.supabase.storage.from('dra-state').download(path);
    // Only a missing file means "no state". Any other failure (network, auth, 5xx) must throw:
    // treating it as empty let the next save overwrite the learner's stored runs.
    if (error) {
      if (isStorageNotFound(error)) return null;
      throw new Error(error.message || 'Failed to read saved state');
    }
    return JSON.parse(await (data as Blob).text());
  }

  // Item files are written before the index, never in parallel with it: if any item fails, the index
  // still lists only items that exist. (In parallel, a saved index could point at an unwritten run —
  // a just-started final then loaded as "no final" and could be started again.)
  private async saveTopicStateCollection(base: string, indexFile: string, itemPrefix: string, index: object, items: Array<{ id: string; data: any }>): Promise<void> {
    await Promise.all(items.map(({ id, data }) => this.topicStateUpload(`${base}/${itemPrefix}-${id}.json`, data)));
    await this.topicStateUpload(`${base}/${indexFile}`, index);
  }

  private async loadTopicStateCollection(base: string, indexFile: string, itemPrefix: string, getPracticeIds: (index: any) => string[], getFinalId: (index: any) => string | null): Promise<{ index: any; items: any[]; finalItem: any | null } | null> {
    const index = await this.topicStateDownload(`${base}/${indexFile}`);
    if (!index) return null;
    const [items, finalItem] = await Promise.all([Promise.all(getPracticeIds(index).map((id) => this.topicStateDownload(`${base}/${itemPrefix}-${id}.json`))), getFinalId(index) ? this.topicStateDownload(`${base}/${itemPrefix}-${getFinalId(index)}.json`) : Promise.resolve(null)]);
    return { index, items: items.filter(Boolean), finalItem };
  }

  async saveDraState(enrollmentId: string, topicId: string, state: any): Promise<void> {
    const base = `enrollments/${enrollmentId}/topics/${topicId}`;
    const practiceScenarios: any[] = Array.isArray(state.practiceScenarios) ? state.practiceScenarios : [];
    const finalScenario = state.finalScenario || null;
    await this.saveTopicStateCollection(
      base,
      'scenarios.json',
      'scenario',
      {
        selectedPracticeScenarioId: state.selectedPracticeScenarioId || null,
        practiceScenarioIds: practiceScenarios.map((s: any) => s.scenarioRunId),
        finalScenarioId: finalScenario?.scenarioRunId || null,
      },
      [...practiceScenarios.map((s: any) => ({ id: s.scenarioRunId, data: s })), ...(finalScenario?.scenarioRunId ? [{ id: finalScenario.scenarioRunId, data: finalScenario }] : [])],
    );
  }

  async loadDraState(enrollmentId: string, topicId: string): Promise<object | null> {
    const base = `enrollments/${enrollmentId}/topics/${topicId}`;
    const result = await this.loadTopicStateCollection(
      base,
      'scenarios.json',
      'scenario',
      (idx) => idx.practiceScenarioIds || [],
      (idx) => idx.finalScenarioId || null,
    );
    if (!result) return null;
    return {
      practiceScenarios: result.items,
      selectedPracticeScenarioId: result.index.selectedPracticeScenarioId,
      finalScenario: result.finalItem,
    };
  }

  async saveInterviewState(enrollmentId: string, topicId: string, state: any): Promise<void> {
    const base = `enrollments/${enrollmentId}/topics/${topicId}`;
    const practiceRuns: any[] = Array.isArray(state.practiceRuns) ? state.practiceRuns : [];
    const finalRun = state.finalRun || null;
    await this.saveTopicStateCollection(
      base,
      'interview.json',
      'interview-run',
      {
        selectedPracticeRunId: state.selectedPracticeRunId || null,
        practiceRunIds: practiceRuns.map((r: any) => r.runId),
        finalRunId: finalRun?.runId || null,
      },
      [...practiceRuns.map((r: any) => ({ id: r.runId, data: r })), ...(finalRun?.runId ? [{ id: finalRun.runId, data: finalRun }] : [])],
    );
  }

  async loadInterviewState(enrollmentId: string, topicId: string): Promise<object | null> {
    const base = `enrollments/${enrollmentId}/topics/${topicId}`;
    const result = await this.loadTopicStateCollection(
      base,
      'interview.json',
      'interview-run',
      (idx) => idx.practiceRunIds || [],
      (idx) => idx.finalRunId || null,
    );
    if (!result) return null;
    return {
      practiceRuns: result.items,
      selectedPracticeRunId: result.index.selectedPracticeRunId,
      finalRun: result.finalItem,
    };
  }

  /**
   * Retrieves progress records based on filters.
   * @param params - Object containing filter parameters (type, courseId, etc.) and pagination options.
   * @returns An object containing data, total count, and hasMore flag.
   */
  async getProgress({ types, courseId, enrollmentId, userId, topicId, interactionId, startDate, endDate, page = 1, limit = 100 }: { types?: string[]; courseId?: string; enrollmentId?: string; userId?: string; topicId?: string; interactionId?: string; startDate?: string; endDate?: string; page?: number; limit?: number }): Promise<{ data: any[]; totalCount: number; hasMore: boolean }> {
    let query = this.supabase.from('progress').select('*', { count: 'exact' });

    if (courseId) {
      query = query.eq('catalogId', courseId);
    }
    if (enrollmentId) {
      query = query.eq('enrollmentId', enrollmentId);
    }
    if (userId) {
      query = query.eq('userId', userId);
    }
    if (topicId) {
      query = query.eq('topicId', topicId);
    }
    if (interactionId) {
      query = query.eq('interactionId', interactionId);
    }
    if (types && types.length > 0) {
      query = query.in('type', types);
    }
    if (startDate) {
      query = query.gte('createdAt', startDate);
    }
    if (endDate) {
      query = query.lte('createdAt', endDate);
    }

    const offset = (page - 1) * limit;
    const { data, error, count } = await query.order('createdAt', { ascending: false }).range(offset, offset + limit - 1);

    return {
      data: data || [],
      totalCount: count || 0,
      hasMore: (count || 0) > offset + limit,
    };
  }

  /** Returns a server-side summary and bounded examples for course/section pulse progress. */
  async getPulseProgressEvidence(params: { catalogId: string; startAt?: string | null; endAt?: string | null; sectionId?: string | null }): Promise<any> {
    const { data, error } = await this.supabase.rpc('pulse_progress_evidence', {
      p_catalog_id: params.catalogId,
      p_start_at: params.startAt || null,
      p_end_at: params.endAt || null,
      p_section_id: params.sectionId || null,
    });
    if (error) throw new Error(error.message);
    return data || { status: 'available', eventCount: 0, learnersWithEvents: 0, eventCountsByType: [], recentEvents: [], essayExamples: [] };
  }

  // Aggregated topic views, active time, and unique completed interactions per topic (server-side;
  // no row cap). The RPC restricts a learner to their own rows and admits staff for section/learner filtering.
  async getTopicViewsEvidence(params: { catalogId: string; startAt?: string | null; endAt?: string | null; sectionId?: string | null; learnerId?: string | null; termId?: string | null }): Promise<any> {
    const { data, error } = await this.supabase.rpc('topic_views_evidence', {
      p_catalog_id: params.catalogId,
      p_start_at: params.startAt || null,
      p_end_at: params.endAt || null,
      p_section_id: params.sectionId || null,
      p_learner_id: params.learnerId || null,
      p_term_id: params.termId || null,
    });
    if (error) throw new Error(error.message);
    return data || { status: 'available', topics: [], total: 0, totalSeconds: 0, totalInteractionsCompleted: 0, totalVideoViews: 0 };
  }

  /**
   * Fetches commit history for a specific file in a repo.
   * @param gitHubToken - GitHub token.
   * @param fileUrl - The API URL for the file commits.
   * @returns Array of commit objects.
   */
  async getTopicCommits(gitHubToken: string, fileUrl: string): Promise<any[]> {
    const res = await this.makeGitHubApiRequest(gitHubToken, fileUrl);
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  }

  /**
   * Updates a file in a GitHub repository.
   * @param gitHubUrl - The API URL of the file.
   * @param content - New content for the file.
   * @param token - GitHub token.
   * @param commitMessage - Message for the commit.
   * @returns The SHA of the new commit.
   */
  /**
   * Reads a file at the default-branch HEAD via the Contents API, returning its decoded text and blob
   * `sha`. The sha is the base for an optimistic-concurrency commit (see `updateGitHubFile`'s
   * `baseSha`). Returns null when the file does not exist yet (404).
   */
  async getGitHubFileAtHead(gitHubUrl: string, token: string): Promise<{ content: string; sha: string } | null> {
    const res = await this.makeGitHubApiRequest(token, gitHubUrl);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Failed to read file: ${res.status} ${res.statusText}`);
    const data = await res.json();
    const base64 = String(data.content || '').replace(/\s+/g, '');
    let content = '';
    if (base64) {
      content = new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
    } else if (data.download_url) {
      // GitHub omits inline content for large files (>1MB); fetch the raw bytes directly.
      const raw = await fetchWithRetry(data.download_url, { cache: 'no-store' });
      if (raw.ok) content = await raw.text();
    }
    return { content, sha: data.sha };
  }

  /**
   * @param baseSha - Optional optimistic-concurrency base. Omit (undefined) for the legacy behavior of
   *   fetching the live HEAD sha and overwriting it. Pass a sha string to commit against that exact
   *   blob (GitHub returns 409 if HEAD moved, surfaced as a `github-conflict` error). Pass null to
   *   create a new file (no base).
   */
  async updateGitHubFile(gitHubUrl: string, content: string, token: string, commitMessage: string, baseSha?: string | null): Promise<string> {
    const commitSha = baseSha !== undefined ? baseSha ?? undefined : await this._getGitHubFileSha(gitHubUrl, token);
    return await this.commitGitHubFile(gitHubUrl, content, token, commitMessage, commitSha);
  }

  /**
   * Commits a file to GitHub (create or update).
   * @param gitHubUrl - The API URL.
   * @param content - Content string or Uint8Array.
   * @param token - GitHub token.
   * @param commitMessage - Message for the commit.
   * @param commitSha - Optional SHA of the previous commit (for updates).
   * @returns The SHA of the new commit.
   */
  async commitGitHubFile(gitHubUrl: string, content: string | Uint8Array, token: string, commitMessage: string, commitSha?: string): Promise<string> {
    let contentBase64: string;
    if (content instanceof Uint8Array) {
      contentBase64 = btoa(
        Array.from(content)
          .map((byte) => String.fromCharCode(byte))
          .join(''),
      );
    } else if (typeof content == 'string') {
      contentBase64 = btoa(new TextEncoder().encode(content).reduce((data, byte) => data + String.fromCharCode(byte), ''));
    } else {
      throw new Error('Invalid content type');
    }

    const finalCommitMessage = await this._formatGitHubCommitMessage(commitMessage);

    const body: any = {
      message: finalCommitMessage,
      content: contentBase64,
    };

    if (commitSha) {
      body.sha = commitSha;
    }

    const commitRes = await this.makeGitHubApiRequest(token, gitHubUrl, 'PUT', body);
    if (!commitRes.ok) {
      // A stale base sha means another commit landed first; surface it as a conflict so the editor can
      // reload rather than letting the generic error read as a transient failure.
      if (commitRes.status === 409) {
        const conflict: any = new Error('This file changed on the server since it was opened.');
        conflict.code = 'github-conflict';
        throw conflict;
      }
      const failure: any = new Error(`Failed to commit file: ${commitRes.status} ${commitRes.statusText}`);
      failure.status = commitRes.status;
      throw failure;
    }

    const commitData = await commitRes.json();
    return commitData.commit.sha;
  }

  /**
   * Deletes a file from GitHub.
   * @param gitHubUrl - The API URL of the file.
   * @param token - GitHub token.
   * @param commitMessage - Message for the commit.
   */
  async deleteGitHubFile(gitHubUrl: string, token: string, commitMessage: string): Promise<void> {
    const commitSha = await this._getGitHubFileSha(gitHubUrl, token);
    if (commitSha) {
      const finalCommitMessage = await this._formatGitHubCommitMessage(commitMessage);
      const body = {
        message: finalCommitMessage,
        sha: commitSha,
      };

      const deleteRes = await this.makeGitHubApiRequest(token, gitHubUrl, 'DELETE', body);
      if (!deleteRes.ok) {
        throw new Error(`Failed to delete file: ${deleteRes.status} ${deleteRes.statusText}`);
      }
    }
  }

  /**
   * Recursively deletes a folder and its contents from GitHub.
   * @param gitHubUrl - The API URL of the folder.
   * @param token - GitHub token.
   * @param commitMessage - Message for the commits.
   */
  async deleteGitHubFolder(gitHubUrl: string, token: string, commitMessage: string): Promise<void> {
    const finalCommitMessage = await this._formatGitHubCommitMessage(commitMessage);
    const getFilesRes = await this.makeGitHubApiRequest(token, gitHubUrl);
    if (!getFilesRes.ok) {
      if (getFilesRes.status === 404) {
        return;
      }
      throw new Error(`Failed to fetch folder contents: ${getFilesRes.status} ${getFilesRes.statusText}`);
    }
    const getData = await getFilesRes.json();
    if (Array.isArray(getData)) {
      for (const item of getData) {
        if (item.type === 'file') {
          const deleteBody = {
            message: finalCommitMessage,
            sha: item.sha,
          };
          const deleteRes = await this.makeGitHubApiRequest(token, item.url, 'DELETE', deleteBody);
          if (!deleteRes.ok) {
            throw new Error(`Failed to delete file: ${deleteRes.status} ${deleteRes.statusText}`);
          }
        } else if (item.type === 'dir') {
          await this.deleteGitHubFolder(item.url, token, finalCommitMessage);
        }
      }
    }
  }

  /**
   * Single choke point for all Supabase edge-function calls, so every one is observed
   * (latency/throughput/errors) in one place. Returns the same `{ data, error }` shape as
   * `supabase.functions.invoke`; a no-op wrapper when observability is disabled. The optional
   * `context` adds metric tags (e.g. `{ kind: 'ai' }` for Gemini calls).
   */
  private async invokeEdge(name: string, body: any) {
    if (isOffline()) return { data: null, error: new Error('This action requires an internet connection.') };
    const op = `edge:${name}`;
    try {
      return await instrument(
        op,
        { fn: name },
        async () => {
          const result = await this.supabase.functions.invoke(name, body);
          // Supabase reports edge errors in-band rather than throwing; rethrow (carrying the HTTP
          // status, when present, for 4xx/5xx classification) so the error is recorded, then
          // recover the original shape below so callers are unaffected.
          if (result?.error) {
            const httpStatus = result.error?.context?.status;
            throw Object.assign(new Error(result.error.message || 'edge function error'), { __edgeResult: result, httpStatus });
          }
          return result;
        },
        (_result: any, err: any) => (err ? httpClass(err?.httpStatus) : 'ok'),
      );
    } catch (err: any) {
      if (err && err.__edgeResult) return err.__edgeResult;
      throw err;
    }
  }

  /**
   * Helper method to make requests to the GitHub API.
   * @param token - GitHub token.
   * @param url - Request URL.
   * @param method - HTTP method (default: GET).
   * @param body - Request body.
   * @returns The fetch response.
   */
  async makeGitHubApiRequest(token: string, url: string, method: string = 'GET', body?: object, accept?: string) {
    const headers: Record<string, string> = {
      Accept: accept || 'application/vnd.github.v3+json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const request: RequestInit = {
      method,
      headers,
      ...(body ? { body: JSON.stringify(body) } : {}),
    };
    return instrument(
      'github',
      { method },
      () => fetch(url, request),
      (res: any, err: any) => (err ? 'error' : httpClass(res?.status)),
    );
  }

  /**
   * Invokes the Canvas API via a Supabase Edge Function.
   * @param endpoint - The Canvas API endpoint.
   * @param method - HTTP method.
   * @param body - Request body.
   * @returns The response data.
   */
  async makeCanvasApiRequest(endpoint: string, method: string = 'GET', body?: object, catalogId?: string) {
    const courseMatch = endpoint.match(/^\/courses\/(\d+)(?:\/|\?|$)/);
    if (!courseMatch?.[1]) {
      throw new Error('Canvas endpoint must include a course id prefix like /courses/{courseId}/...');
    }

    const { data, error } = await this.invokeEdge('canvas', {
      body: { courseId: courseMatch[1], catalogId, endpoint, method, body },
    });

    if (error) {
      throw new Error(error.message);
    }

    return data;
  }

  /**
   * Invokes the Canvas gradebook edge function for secure grade passback.
   */
  async makeCanvasGradebookRequest(params: { courseId: string; catalogId?: string; topicType: 'exam' | 'project' | 'dra' | 'interview' | 'mastery' | 'attendance'; percentCorrect: number; pointsPossible: number; canvasAssignmentId?: number | string; canvasQuizId?: number | string; learnerEmail?: string; autoGrade?: boolean; feedback?: string; submissionUrl?: string; submissionText?: string }) {
    const { data, error } = await this.invokeEdge('canvasgradebook', {
      body: params,
    });

    if (error) {
      const edgeMessage = await extractEdgeFunctionErrorMessage(error, data);
      throw new Error(edgeMessage || error.message);
    }

    return data;
  }

  /**
   * Asks the canvasgradebook edge function whether a learner is enrolled in the Canvas course
   * for a given course id. Used by the client to gate the "Submit to Gradebook" affordance
   * without granting learners access to the broader Canvas proxy.
   */
  async checkCanvasGradebookEligibility(params: { courseId: string; catalogId?: string; learnerEmail: string }): Promise<{ eligible: boolean; error?: string }> {
    const { data, error } = await this.invokeEdge('canvasgradebook', {
      body: { mode: 'check', courseId: params.courseId, catalogId: params.catalogId, learnerEmail: params.learnerEmail },
    });

    if (error) {
      const edgeMessage = await extractEdgeFunctionErrorMessage(error, data);
      throw new Error(edgeMessage || error.message);
    }

    return { eligible: Boolean(data?.eligible), error: data?.error };
  }

  /**
   * Resolves a learner's numeric Canvas user id (via the canvasgradebook edge function) so the
   * client can link to their Canvas grades page. Returns canvasUserId: null when the learner is
   * not found in the Canvas course. Restricted server-side to course staff (root/editor/mentor).
   */
  async getCanvasLearnerId(params: { courseId: string; catalogId?: string; learnerEmail: string }): Promise<{ canvasUserId: number | null; error?: string }> {
    const { data, error } = await this.invokeEdge('canvasgradebook', {
      body: { mode: 'userLookup', courseId: params.courseId, catalogId: params.catalogId, learnerEmail: params.learnerEmail },
    });

    if (error) {
      const edgeMessage = await extractEdgeFunctionErrorMessage(error, data);
      throw new Error(edgeMessage || error.message);
    }

    return { canvasUserId: data?.canvasUserId ?? null, error: data?.error };
  }

  /**
   * Reads a learner's current Canvas grades for display: an overall course grade plus a
   * per-assignment breakdown. `found` is false when the learner isn't in the Canvas course.
   */
  async getCanvasGrades(params: { courseId: string; catalogId?: string; learnerEmail: string; includeAssignmentDueDates?: boolean }): Promise<{ found: boolean; overall: { score: number | null; grade: string | null } | null; assignments: { name: string; score: number | null; pointsPossible: number | null; grade: string | null; dueAt?: string | null; submittedAt?: string | null; missing?: boolean; late?: boolean; excused?: boolean }[]; assignmentDueDates?: { id: string | number | null; name: string; learnerDueAt: string | null; courseDueAt: string | null; baseDueAt: string | null }[]; error?: string }> {
    const { data, error } = await this.invokeEdge('canvasgradebook', {
      body: {
        mode: 'grades',
        courseId: params.courseId,
        catalogId: params.catalogId,
        learnerEmail: params.learnerEmail,
        includeAssignmentDueDates: params.includeAssignmentDueDates === true,
      },
    });

    if (error) {
      const edgeMessage = await extractEdgeFunctionErrorMessage(error, data);
      throw new Error(edgeMessage || error.message);
    }

    return {
      found: Boolean(data?.found),
      overall: data?.overall ?? null,
      assignments: Array.isArray(data?.assignments) ? data.assignments : [],
      assignmentDueDates: Array.isArray(data?.assignmentDueDates) ? data.assignmentDueDates : undefined,
      error: data?.error,
    };
  }

  /** Reads current Canvas roster grades in one batched request; term dates use each assignment's base due date. */
  async getCanvasRosterGrades(params: { courseId: string; catalogId: string; emails: string[]; startDate?: string | null; endDate?: string | null }): Promise<{ gradesByEmail: Record<string, any>; studentCount: number; termAssignmentCount: number; undatedAssignmentsExcluded: number }> {
    const { data, error } = await this.invokeEdge('canvasgradebook', {
      body: {
        mode: 'rosterGrades',
        courseId: params.courseId,
        catalogId: params.catalogId,
        emails: params.emails,
        startDate: params.startDate || null,
        endDate: params.endDate || null,
      },
    });

    if (error || data?.ok === false) {
      const edgeMessage = await extractEdgeFunctionErrorMessage(error, data);
      throw new Error(edgeMessage || data?.error || error?.message || 'Unable to retrieve Canvas roster grades.');
    }

    return {
      gradesByEmail: data?.gradesByEmail || {},
      studentCount: Number(data?.studentCount) || 0,
      termAssignmentCount: Number(data?.termAssignmentCount) || 0,
      undatedAssignmentsExcluded: Number(data?.undatedAssignmentsExcluded) || 0,
    };
  }

  /**
   * Invokes the Gradebook overview edge function for course-level learner summaries.
   */
  async makeMasteryOverviewRequest(params: { courseId: string; learnerId?: string; sectionId?: string; startDate?: string; endDate?: string; includeAttendance?: boolean }) {
    const { data, error } = await this.invokeEdge('masteryoverview', {
      body: params,
    });

    if (error) {
      throw new Error(error.message);
    }

    return data;
  }

  /**
   * Invokes the URL validation edge function to validate URL reachability server-side.
   */
  async makeUrlValidationRequest(params: { url: string; timeoutMs?: number; includeContent?: boolean; maxChars?: number }) {
    const { data, error } = await this.invokeEdge('urlvalidator', {
      body: params,
    });

    if (error) {
      throw new Error(error.message);
    }

    return data;
  }

  // `mode`: 'review' (default, the code review), 'questions' (questions about the learner's code,
  // pinned to the latest commit) or 'answers' (grades answers to a signed question set).
  async makeGithubGradeRequest(params: { url: string; title?: string; body?: string; gradingCriteria: string; mode?: 'review' | 'questions' | 'answers'; questionCount?: number; previousQuestions?: string[]; commitSha?: string; questions?: any[]; questionsToken?: string; answers?: string[]; courseTitle?: string; audienceLevel?: string; topicTitle?: string; topicInstruction?: string; previousScore?: number; previousFeedback?: string }) {
    const { data, error } = await this.invokeEdge('githubgrade', {
      body: params,
    });

    if (error) {
      throw new Error(error.message);
    }
    if (data?.ok === false) {
      throw new Error(data.error || 'GitHub grading failed.');
    }
    return data;
  }

  async resolveGitHubSnapshotRef(params: { owner: string; repository: string; ref: string }): Promise<string | null> {
    const { data, error } = await this.invokeEdge('githubsnapshot', {
      body: params,
    });

    if (error) {
      throw new Error(error.message);
    }

    const sha = String(data?.sha || '').trim();
    return sha || null;
  }

  /**
   * Invokes the Gemini AI API via a Supabase Edge Function.
   * @param body - The prompt and other parameters.
   * @returns The text content of the AI response.
   */
  async makeGeminiApiRequest(body: object) {
    const { data, error } = await this.invokeEdge('gemini', { body: { method: 'POST', body } });

    if (error) {
      throw new Error(error.message);
    }

    if (data.error) {
      throw new Error((data.error.message || 'Error from AI service').split('.')[0]);
    }

    // Throws a readable reason (recitation, safety, token limit, blocked prompt) when there's no text.
    return extractGeminiText(data);
  }

  /**
   * Invokes the Gemini image generation model via a Supabase Edge Function.
   * @param body - The prompt and image generation configuration.
   * @returns The generated image data and mime type.
   */
  async makeGeminiImageApiRequest(body: object): Promise<{ data: string; mimeType: string }> {
    const { data, error } = await this.invokeEdge('gemini', { body: { method: 'POST', model: 'gemini-3-pro-image-preview', body } });

    if (error) {
      throw new Error(error.message);
    }

    if (data.error) {
      throw new Error((data.error.message || 'Error from AI image service').split('.')[0]);
    }

    const candidate = data?.candidates?.[0];
    const parts = candidate?.content?.parts;
    if (!Array.isArray(parts)) {
      throw new Error('Invalid response format from AI image service');
    }

    const imagePart = parts.find((part) => part?.inlineData?.data || part?.inline_data?.data || part?.inlineData?.data?.data || part?.inline_data?.data?.data);
    const inlineData = imagePart?.inlineData || imagePart?.inline_data;
    const imageData = typeof inlineData?.data === 'string' ? inlineData.data : inlineData?.data?.data;
    const mimeType = inlineData?.mimeType || inlineData?.mime_type || inlineData?.data?.mimeType || inlineData?.data?.mime_type || 'image/png';

    if (!imageData) {
      const textResponse = parts
        .map((part) => part?.text)
        .filter(Boolean)
        .join(' ')
        .trim();
      const finishReason = candidate?.finishReason || candidate?.finish_reason;
      const blockReason = data?.promptFeedback?.blockReason || data?.prompt_feedback?.block_reason;
      const detail = textResponse || blockReason || finishReason;
      throw new Error(`AI image service did not return an image${detail ? `: ${detail}` : ''}`);
    }

    return { data: imageData, mimeType };
  }

  async _getGitHubFileSha(gitHubUrl: string, token: string): Promise<string | undefined> {
    const getRes = await this.makeGitHubApiRequest(token, gitHubUrl);
    if (getRes.ok) {
      const getData = await getRes.json();
      return getData.sha;
    }
  }

  private async _formatGitHubCommitMessage(commitMessage: string): Promise<string> {
    const userName = String(this.currentUserDisplayName || '').trim();
    return `${userName} - ${commitMessage}`;
  }

  async _loadUser({ id }: { id: string }) {
    const { data, error } = await this.supabase.from('user').select('id, name, email, settings').eq('id', id).single();

    if (error) {
      throw new Error(error.message);
    }

    const user = new User({ ...data, roles: await this._loadUserRoles({ id: data.id }) });
    this.currentUserDisplayName = String(data?.name || '').trim() || String(data?.email || '').trim() || null;

    return user;
  }

  async _loadUserRoles({ id }: { id: string }) {
    const { data, error } = await this.supabase.from('role').select('user, right, object, settings').eq('user', id);

    if (error) {
      throw new Error(error.message);
    }

    return data;
  }

  private async _ensureUserRecord(authUser: any, fallback: { name?: string; email?: string }) {
    const rawName = authUser.user_metadata?.name || fallback.name || (fallback.email ? fallback.email.split('@')[0] : 'New User');
    const name = String(rawName).trim() || 'New User';
    const email = String(authUser.email || fallback.email || '').trim();
    if (!email) {
      throw new Error('Unable to determine user email');
    }

    const userData = {
      id: authUser.id,
      email,
      name,
      settings: { language: 'en' },
    };

    const { error: upsertError } = await this.supabase.from('user').upsert(userData);
    if (upsertError) {
      throw new Error(upsertError.message);
    }
  }
}

const service = await Service.create();
export default service;

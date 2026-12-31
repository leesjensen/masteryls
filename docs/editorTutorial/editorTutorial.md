<img src="../../public/masteryls-logo-horizontal.png" width="300" />

# Editor Tutorial

This tutorial explains the full authoring and course-operations workflow in MasteryLS, from course creation to editing, interactions, settings, analytics, gradebook, and observe mode.

## Quick Start Checklist

If you are new to MasteryLS editing, use this checklist as a first-run path through the core workflow. It is intentionally hands-on: you will create/edit content, validate rendering, confirm settings, and verify operational views (metrics, activity, gradebook, observe mode) in one pass.

- [ ] Create a course (`New course`) or open an existing editor-assigned course.
- [ ] Open a topic and switch `View -> Edit` in the classroom toolbar.
- [ ] Make a small markdown change (heading or paragraph) and verify changed-line markers.
- [ ] Insert one interaction template from the editor toolbar (for example, multiple-choice).
- [ ] Switch back to View mode and confirm the interaction renders/behaves correctly.
- [ ] If needed, add a file or paste an image and verify the markdown reference.
- [ ] Open course `Settings`, confirm metadata, and save changes.
- [ ] If using Canvas, run `Link course` and verify external references.
- [ ] Open the MasteryView `Metrics` tab and `Activity` once to verify progress/analytics visibility.
- [ ] Open `MasteryView`, expand a learner row, and test `Observe` / `Exit observe`.

## 1) Course Creation and Getting to Edit Mode

> [!NOTE]
>
> You must be a MasteryLS editor in order to create courses

### Create a course

Use the user menu (`New course`) to create a course. You can:

- Generate starter structure with AI, or
- Create from a template repository.

After creation, the course is added to catalog and you are set as an editor for that course.

Once you have MasteryLS fully deployed you can now log into your installation of MasteryLS using the **root email** you provided to the MasteryLS CLI for installation. This user has full root access to your installation.

After logging in, you will see the root user's dashboard. Click on the user menu and select **New Course**.

![Create Course](createCourseNav.png)

Enter the information about the course. Don't generate the course from your description on your first course. You can experiment with that later.

You need to provide your GitHub account name, repo, and personal access token (PAT) for the location where you want to create the course repository. Make sure that the PAT you provide has **Administration** and **Contents** read/write rights.

To create your token access:

1. Open GitHub with your user account where you want to create your backing course repository
1. Acess the settings to create the token: `Settings`>`Developer settings`>`Personal access tokens`
1. Generate a new fine-grained personal access token with **Administration** and **Contents** read/write rights

Here is what the GitHub settings screen looks like after creating your token.
<img width="600" src="tokenRights.png" />

You can then provide your token to create the course.

![Provide course properties](courseParams.png)

Congratulations! You have successfully installed MasteryLS and created your first course.

![View your course](firstCourse.png)

### AI course generation

When you choose AI generation during course creation, MasteryLS asks the model to produce a starter course structure (modules + topics + topic descriptions). This is designed to accelerate initial planning, not replace instructional review.

Recommended workflow:

1. Provide a specific course title and description.
2. Review module sequence for a clear learning progression.
3. Refine generated topic titles/descriptions before drafting content.

Best practices:

- Be explicit about audience level and scope in the description.
- Keep capstone/project expectations clear in the prompt.
- Treat generated structure as a **draft blueprint**. You will need to enhance, add, remove, and curate the list of generated topics.

### Link an existing course to Canvas

If you want to use Canvas as the gradebook for the course then use `Link course` from the user menu to connect MasteryLS content to a Canvas course. This supports:

- Linking pages/quizzes/assignments
- Selecting schedule file for due-date syncing
- Restricting topic subset to link
- Repair/re-link/unlink workflows

Re-linking with **Delete existing pages, quizzes, assignments, and modules** also deletes the *Reading interactions* and *Attendance* assignments (the Canvas front page is unset and deleted too; if the course **Home** is set to *Pages Front Page*, Canvas won't allow that, so that one page is kept), so the form offers to create them again. **Repair** reconnects those two assignments by name and forgets any that no longer exist in Canvas.

<img src="linkToCanvas.png" width="600" />

### Enable editing mode

1. Open a course topic.
2. In classroom toolbar, use the `Edit/View` slider to switch to edit.
3. The center pane switches to markdown editor.

<img src="editMode.png" width="600" />

Notes:

- Edit controls are shown only for course editors/root.
- In observe mode, editing and submission actions are read-only.

## 2) Managing Topics and Modules

In the `Course` sidebar tab (edit mode):

- Add, rename, and delete modules.
- Add, rename, and delete topics.
- Drag-and-drop topics to reorder.
- Generate all stubbed topics with AI (`state: stub` + description).
- Open the **Terms & Sections** TOC entry to create and manage database-backed schedules; legacy schedule files remain available for older courses.

<img src="editingContents.png" width="200" />

### AI topic generation

AI topic generation turns stub topics into first-draft lesson markdown. It uses topic descriptions (and module/course context) to generate prose and structure quickly.

<img src="generateTopic.png" width="200" />

Recommended workflow:

1. Write high-quality topic descriptions first (objective + constraints + expected depth).
2. Generate one topic, inspect quality, then tune descriptions.
3. Generate remaining topics in batches.
4. Perform an editorial pass for correctness, style, and consistency.

Pre-publish checks:

- Validate technical correctness of examples.
- Remove duplicate/redundant sections.
- Confirm links, code blocks, and interactions behave correctly in View mode.
- Ensure generated interactions have valid UUID IDs and intended settings.

Published learner behavior:

- Unpublished topics are filtered from learner-facing TOC.
- Due date labels can appear on topics when schedule due-items map to topic links/titles.

## 3) Using the Editor and Toolbar

The editor supports standard behaviors: selection editing, multi-cursor, undo/redo, search/replace, keyboard shortcuts, and line-level precision editing.

- Draft section headings first (`##`, `###`), then fill content.
- Insert interactions from templates, then tune JSON options.
- Frequently switch to View mode to validate rendering and UX.
- Use changed-line markers before commit.
- **Do not copy interactions**. The generated ID must be unique for each interaction. Use the toolbar button to first create the masteryls code fence and then copy the body of the interaction if desired.

### Tool categories

<img src="editorToolbar.png" width="600" />

#### Editor toggle group

- `Word Wrap`: Toggle long-line wrapping.
- `Line Numbers`: Toggle gutter numbers.
- `Changed Lines`: Toggle changed-line markers against committed content.

#### Format group

- **Bold**: wrap selection in `**...**`
- **Italic**: wrap selection in `*...*`
- **Inline Code**: wrap selection in `` `...` ``
- **Heading 2**: prefix line with `## `
- **Heading 3**: prefix line with `### `

#### Content group

- **Table**: inserts markdown table template.
- **Bullet List**: prefixes list item with `- `.
- **Link**: opens topic-link selector and inserts internal topic link markdown.
- **Image**: inserts image markdown placeholder.

#### Quiz/Interaction template group

- **Multiple Choice**: inserts a single-answer graded question (`multiple-choice`) where one option is correct.
- **Multiple Select**: inserts a multi-answer graded question (`multiple-select`) where multiple options can be correct.
- **Essay**: inserts a free-response graded prompt (`essay`) for longer written learner answers.
- **Teaching**: inserts an AI teaching/conversation interaction (`teaching`) where learner responses are evaluated from the teaching dialogue.
- **File Submission**: inserts a file upload submission interaction (`file-submission`) for deliverables like documents, code archives, or media.
- **URL Submission**: inserts a URL-based submission interaction (`url-submission`) that can validate links and optionally grade via criteria.
- **GitHub Submission**: inserts a repository code review (`github-submission`) graded against your criteria.
- **GitHub Questions**: inserts questions about the learner's own repository (`github-questions`); their answers are graded.
- **Web Page**: inserts an embeddable HTML interaction (`web-page`) using inline HTML or an external topic file.
- **AI Web Page**: inserts a generation/edit/submit web-page workflow (`ai-web-page`) with optional AI prompting and rubric grading.

Each template inserts a `masteryls` interaction fence with starter JSON/body.

#### AI group

- **AI generated quiz**: creates a quiz fence and normalizes interaction IDs.
- **AI generated section**: opens a multi-line prompt box describing the section you want, then adds the generated section markdown. Press Ctrl/Cmd+Enter or **Generate** to submit.
- **AI prompt response**: opens a multi-line prompt box (so you can paste in plenty of context) and inserts the AI-generated prose/content. Press Ctrl/Cmd+Enter or **Generate** to submit.
- **AI modify selected markdown**: rewrites only selected range.
- **AI topic review**: spelling/grammar/content review.
- **AI generated image**: generates image asset and inserts markdown.
- **AI update topic description**: summarizes the topic as it is in the editor now (including changes you haven't committed yet) into a new course-outline description, the same kind of summary that **Summarize topics** in Settings writes for every topic. You review and can edit the text before choosing **Save description**, which commits `course.json`; the topic content itself is not changed. Use it after a major rewrite of one topic. The button is not shown for exam topics or other topic types that Summarize topics skips.

The quiz, section, and prompt-response tools send the AI more than your request: the course title and description, the course's **audience level** (see Settings), the module, the current topic's content and heading outline, the interactions already in the topic (so a new quiz doesn't duplicate one), and the text around your cursor. Place the cursor where you want the content to go before you run them, so the result fits that spot.

## 4) Managing Files and Pasting Images

### Files

- Add topic files and remove files from editor file tools.
- Insert file links/media references into markdown.
- Preview files: the pane to the right of the file list shows the file you selected most recently. Images, PDFs, audio, video, and text or code files (Markdown, JSON, CSS, and so on) are shown; HTML pages are shown as a page with their scripts turned off. Other file types say no preview is available. Very long text files show only their beginning.

### Pasted images

<img src="pastedImage.png" width="600" />

- Paste image directly into editor.
- MasteryLS creates topic asset files and inserts markdown references.
- Duplicate names get unique suffixes automatically.
- Image resize flow can be used before insertion.

## 5) View Commits and Apply History

<img src="commitHistory.png" width="500" />

In edit mode commit/history tools:

- View topic commit history.
- Open diffs for prior commits.
- Apply selected revision/diff back into current editor.

Use this to recover from mistakes, compare revisions, and audit changes.

## 6) Manage Terms, Sections, Schedules, and Attendance

<img src="../learnerTutorial/schedule.png" width="700" />

The classroom table of contents has a **Terms & Sections** entry for root users and course editors. Open it to manage the course's terms, sections, and schedules. Course Settings no longer contains a separate Terms & Sections link.

### Terms and sections

- Create terms to organize instruction periods. Sections are listed beneath their term.
- A section groups learners, can be assigned a schedule, and can have attendance enabled.
- Learners with multiple sections available choose one while enrolling. The enrollment is tied to that section, which determines the learner's schedule. Section availability is based on its schedule date range; sections without a schedule or date range remain available.
- Course staff (root, editors, and mentors) always join a course without a section, so they are never part of a learner roster. Use the schedule picker to choose which schedule you see; your choice is remembered. Staff never check in to attendance or take their own pulse, and are not counted in attendance or course/section pulses.
- Select a section's learner count to open MasteryView with that section selected. In the roster, use the enrollment action to move a learner to a different section or unenroll them. A section with learners cannot be deleted, and a term can only be deleted when its sections have no learners. MasteryView shows one term at a time: the **Term** dropdown above the tabs defaults to the current term and scopes the Roster, Metrics and Pulses tabs, and the Section filter lists only that term's sections. Staff without a section are not listed. For staff who are still in a section (from before staff stopped joining sections), the section list also offers **No section (staff)**, which takes them out of the section's roster without unenrolling them.

### Schedule metadata and content

The **Schedules** panel manages schedule records independently from terms. Create a schedule, copy an existing schedule, edit its title or date range, and assign it to sections. A schedule can be shared by sections in different terms. **View** opens the schedule in the classroom.

The schedule editor edits Markdown content only: weeks and sessions, external links, and special days. Its title and date range are managed in the Schedules panel. When you open an empty date picker for a session or special day, it fills in the previous entry's date (or today, if there is none) so you can pick a nearby date quickly.

Drag a session by its grip to move it. A blue line shows where it will land: drop on the top half of a session to place it before that session, or the bottom half to place it after, so you can drop a session at the top or end of any week. The moved session joins that week. Drag a Due, Topics, or Slides item by its small grip to reorder it or move it to the same column of another session (a Due item stays a Due item). Drop it on the left or right half of an item to place it before or after that item, or on an empty part of a column to add it at the end. Click **Commit** to save.

Session due items can provide due-date labels in the topic list. A section-assigned schedule is locked for learners; older courses without database schedule records can continue to use legacy `course.json` schedule files.

### Attendance

Attendance is enabled separately for each section in the Terms & Sections view. Open **Attendance** from the classroom table of contents to review sessions across **All sections** by default. Choose a section with attendance enabled to review its sessions and start or close a session. The All sections view does not offer the option to start a session. Sections without attendance enabled are not listed individually. Share the displayed four-digit check-in code with learners. Learners see Attendance only when their section has it enabled; the Attendance view does not change the enable setting.

## 7) Interactions: Format, Parameters, and Examples

All interactions use a fenced `masteryls` block:

````
```masteryls
{"id":"<uuid>", "title":"Interaction title", "type":"multiple-choice"}
Body/instructions...
```
````

Additional examples:

- Full interaction examples: [example-topic.md](../example-topic/example-topic.md)
- AI web page authoring examples: [example-topic.md#ai-web-page-authoring-notes](../example-topic/example-topic.md#ai-web-page-authoring-notes)

### Core JSON parameters (common)

- `id` (string): unique interaction identifier. Use UUID format.
- `title` (string): label shown above interaction.
- `type` (string): interaction type selector.

### Interaction types at a glance

Every submission is recorded in the learner's progress history. Types marked **AI** return a percent and written feedback from the AI, guided by the interaction's `gradingCriteria`.

| Type | What the learner does | How it's scored | Feedback | Notes |
|---|---|---|---|---|
| `multiple-choice` | Picks one answer | Automatic: right minus wrong picks, divided by the number of right answers | Your feedback for each choice; the AI writes it when you didn't | The only types with fixed correct answers |
| `multiple-select` | Picks several answers | Same formula as multiple choice | Same | Same component as multiple choice |
| `essay` | Writes free text | **AI** percent | **AI**, using your criteria, the text above the interaction in the topic, and the learner's previous attempt | The main open-ended writing type |
| `prompt` | Writes a prompt or response | **Not graded** | The AI answers what the learner wrote | Practice with AI; adds no mastery value |
| `teaching` | Teaches an AI "student" in a chat | **AI** understanding score from the end of the conversation | The AI student's replies | The AI student asks questions and never answers them itself |
| `file-submission` | Uploads one or more files | **AI** percent; 100% with no criteria | **AI** | Staff can open the uploaded files in the response review |
| `url-submission` | Submits a link | Optional link check, then an **AI** grade of the page | **AI**; adds a note when a long page was only partly read | Set `validateUrl` to check the link works |
| `github-submission` | Submits a GitHub repository link | **AI** grade of the repository's code | **AI**; names any files skipped because of size | |
| `github-questions` | Submits a GitHub repository link, then answers questions about their own code | **AI** grade of the answers, checked against the code (mean of the per-question scores) | **AI**, per question, plus a summary | `questionCount` (default 3); optional `maxAttempts`; staff see each answer and a paste summary |
| `ai-web-page` | Has the AI write HTML from a prompt, edits it, then submits | **AI** percent; 100% with no criteria | **AI** | Can only be resubmitted after the HTML changes |
| `survey` | Picks options; several with `multipleSelect` | **Not graded** | "Submission recorded" | Staff see a summary of all answers |
| `likert` | Rates several statements on a scale | Percent of statements answered, not what was chosen | A "received" message with the date | Measures completion |
| `web-page` | Interacts with embedded HTML, written inline or loaded from a file | **No submission** | None | Records nothing |

Three topic types are whole-topic assessments rather than embedded interactions:

| Topic type | What it is |
|---|---|
| `exam` | A timed set of interactions with Not started, In progress, and Completed states; per-question feedback isn't shown during the exam |
| `dra` | Disciplinary-reasoning assessment: a staged investigation with an AI chat and notes for each stage, scored on completion; practice and final modes |
| `interview` | An AI mock interview over one or more sessions, scored on Competency and Disposition; practice and final modes |

### 7.1 Multiple choice

What it does: Presents a single-answer objective question and awards score based on the selected option versus the defined correct option.

<img src="mcInteraction.png" width="400" />

````
```masteryls
{"id":"39280", "title":"Multiple choice", "type":"multiple-choice", "syncGrade":false, "autoGrade":false }
Simple **multiple choice** question

- [ ] This is **not** the right answer
- [x] This is _the_ right answer
- [ ] This one has a [link](https://cow.com)
```
````

Parameters:

- `type: "multiple-choice"`
- Exactly one intended correct choice marked with `[x]`.
- `syncGrade` (bool): enables manual "Submit to Gradebook" button after submission feedback.
- `autoGrade` (bool): controls posted-grade vs comment-only behavior in linked gradebook.

### 7.2 Multiple select

<img src="mcInteraction.png" width="400" />

What it does: Presents a multi-answer objective question where learners can choose multiple options; scoring accounts for both correct and incorrect selections.

````
```masteryls
{"id":"39281", "title":"Multiple select", "type":"multiple-select", "syncGrade":false, "autoGrade":false }
A **multiple select** question can have multiple answers.

- [ ] Wrong
- [x] Correct
- [x] Also correct
```
````

Parameters:

- `type: "multiple-select"`
- Multiple `[x]` answers allowed.
- `syncGrade` (bool): enables manual "Submit to Gradebook" button after submission feedback.
- `autoGrade` (bool): controls posted-grade vs comment-only behavior in linked gradebook.

### 7.3 Essay

<img src="../learnerTutorial/essayInteraction.png" width="400" />

What it does: Collects a free-form written response for qualitative evaluation and feedback.

````
```masteryls
{"id":"b1de730b-9331-4e2f-8c7b-b8ff66a51a03", "title":"Your thoughts?", "type":"essay", "gradingCriteria":"- Answers both parts of the prompt\n- Uses evidence from the lesson\n- Explains reasoning clearly" }
Simple **essay** question
```
````

Parameters:

- `type: "essay"`
- `gradingCriteria` (string, optional): Additional grading criteria used by AI when scoring and generating feedback. The additional grading criteria is applied together with the essay prompt and surrounding content. This gives you the opportunity to add criteria that is not specifically displayed to the learner.
- `syncGrade` (bool): enables the manual "Submit to Gradebook" button after grading feedback.
- `autoGrade` (bool): controls posted-grade vs comment-only behavior in the linked gradebook.
- Body is prompt/context.

### 7.4 Survey

<img src="surveyInteraction.png" width="40" />

What it does: Collects non-graded learner preference/feedback responses as either single-select or multi-select choices.

````
```masteryls
{"id":"40824056-92f3-48e6-8f68-f0f63d67071f", "title":"Multiple select survey", "type":"survey",  "multipleSelect": "true" }
What would you have as a pet?

- [ ] Cat
- [ ] Dog
```
````

Parameters:

- `type: "survey"`
- `multipleSelect`: `"true"` for multi-select behavior; omitted/false behaves as single-select survey.

### 7.5 Likert

<img src="../learnerTutorial/likertInteraction.png" width="400" />

What it does: Collects scaled sentiment across multiple statements and supports aggregated results reporting.

````
```masteryls
{"id":"9f6b1470-6384-45f8-a13a-045b9278f6a2", "title":"Lesson Reflection", "type":"likert", "showResults":"always"}
Rate each statement on the same scale.

Scale: Strongly disagree | Disagree | Neutral | Agree | Strongly agree

| qid | item |
|-----|------|
| prep | I came prepared for class. |
| engage | I stayed engaged throughout the lesson. |
```
````

Parameters:

- `type: "likert"`
- `showResults`: `always` or `editor`
- `required`: optional (`false` allows partial responses)
- `Scale:` line defines ordered labels
- table columns: question id + question text (`qid/id` and `item/statement/question` aliases supported)

### 7.6 File submission

<img src="../learnerTutorial/fileInteraction.png" width="400" />

What it does: Collects one or more uploaded files as learner deliverables for project evidence and optional gradebook workflows.

````
```masteryls
{"id":"39283", "title":"File submission", "type":"file-submission", "syncGrade":false, "autoGrade":false }
Simple **submission** by file
```
````

Parameters:

- `type: "file-submission"`
- `gradingCriteria` (string, optional): rubric used by AI to score the uploaded file(s) and generate feedback. Applied together with the prompt and surrounding content; lets you add criteria not shown to the learner.
- `syncGrade` (bool): enables manual “Submit to Gradebook” after grading feedback.
- `autoGrade` (bool): controls posted-grade vs comment-only behavior in linked gradebook.

### 7.7 URL submission

<img src="../learnerTutorial/urlInteraction.png" width="400" />

What it does: Collects a learner URL submission, optionally validates/rewrites the URL, optionally grades with criteria, and can sync results to gradebook.

````
```masteryls
{"id":"39287", "title":"URL submission (AI criteria + URL transform)", "type":"url-submission", "validateUrl":true, "syncGrade":false, "autoGrade":false, "gradingCriteria":"- Include a section named HTML Deliverable\n- At least two completed checklist items are explained clearly", "urlPrompt":"Convert the user provided URL to create a URL that is the path to the raw GitHub content for the README.md file." }
Submit your repository URL.
```
````

Parameters:

- `type: "url-submission"`
- `validateUrl` (bool): validates URL format/reachability.
- `gradingCriteria` (string): rubric for AI grading.
- `urlPrompt` (string): transformation prompt for target URL extraction.
- `syncGrade` (bool): enable manual gradebook submission.
- `autoGrade` (bool): include posted score when syncing.

### 7.8 Teaching

<img src="../learnerTutorial/teachingInteraction.png" width="400" />

What it does: Runs an AI-assisted teaching dialogue where learner messages are evaluated and submitted as an instructional interaction outcome.

````
```masteryls
{"id":"b1de730b-9331-4e2f-8c7b-b8ff66a51a03", "title":"Teaching", "type":"teaching" }
Help me understand the **Socratic method**.
```
````

Parameters:

- `type: "teaching"`
- `syncGrade` (bool): enables the manual "Submit to Gradebook" button after grading feedback.
- `autoGrade` (bool): controls posted-grade vs comment-only behavior in the linked gradebook.
- Body is teaching objective/context.
- The AI "student" sees the topic content around the interaction and the course's audience level, and scores the learner's explanation against that content.

### 7.9 Prompt

<img src="promptInteraction.png" width="400" />

What it does: Captures and evaluates learner-authored prompts as a prompt-engineering style interaction.

````
```masteryls
{"id":"b1de730b-9331-4e2f-8c7b-b8ff66a51a03", "title":"Prompt", "type":"prompt" }
Ask the learner to craft a prompt.
```
````

Parameters:

- `type: "prompt"`
- `syncGrade` (bool): enables the manual "Submit to Gradebook" button after grading feedback.
- `autoGrade` (bool): controls posted-grade vs comment-only behavior in the linked gradebook.
- Body defines task/prompt constraints.

### 7.10 Web page

<img src="simpleWebPageInteraction.png" width="400" />

What it does: Renders embedded HTML content (inline or file-based) inside the lesson so learners can view or interact with a page artifact.

````
```masteryls
{"id":"b1de730b-9331-4e2f-8c7b-b8ff66a51a03", "title":"Web Page", "type":"web-page", "file":"instruction/topic1/starter-page.html", "height":"100px"}
This body text is optional when using `file`.
```
````

Parameters:

- `type: "web-page"`
- `file`: HTML path resolved from topic path.
- `height`: initial frame height (number px or CSS unit string).
- Inline HTML body may be used; if both inline HTML and `file` exist, inline HTML takes precedence.

You can use the Web Page interaction to create interactive demos in your content. The following shows an interaction that demonstrates Hick's Law.

<img src="hicksLawInteraction.png" width="600" />

### 7.11 AI web page

<img src="../learnerTutorial/aiWebPageInteraction.png" width="400" />

What it does: Provides an AI-assisted workflow to generate/edit HTML, then submit for rubric-based evaluation.

#### Reference to topic file

````
```masteryls
{"id":"b1de730b-9331-4e2f-8c7b-b8ff66a51a03", "title":"AI Web Page", "type":"ai-web-page", "allowAiPrompt":false, "file":"instruction/topic1/starter-page.html"}
Revise the starter HTML manually, then submit.
```
````

#### Reference to embedded HTML

````
```masteryls
{"id":"b1de730b-9331-4e2f-8c7b-b8ff66a51a03", "title":"AI Web Page", "type":"ai-web-page", "allowAiPrompt":false}
Revise the starter HTML manually, then submit.

~~~html
<h1>hello</h1>
~~~
```
````

Parameters:

- `type: "ai-web-page"`
- `allowAiPrompt` (bool): show/hide prompt generation UI.
- `gradingCriteria` (string): rubric for submit-time grading.
- `file`: optional starter HTML file.
- `height`: optional frame height.
- `syncGrade` (bool): enables the manual "Submit to Gradebook" button after grading feedback.
- `autoGrade` (bool): controls posted-grade vs comment-only behavior in the linked gradebook.

### 7.12 GitHub submission

What it does: Collects a public GitHub repository URL from the learner and grades the **contents of the repository** against your criteria. On submit, MasteryLS reads the repository's files and an AI evaluates them, returning a score (0–100) and actionable markdown feedback that references real file paths (highlighting what the application code does well and where it falls short). This differs from URL submission (7.7): a URL submission validates/transforms a single link, whereas a GitHub submission fetches and evaluates the repository itself.

The learner input is validated against the `https://github.com/owner/repo` form before submission is enabled.

Insert it with the **GitHub Submission** toolbar button (a folder icon), which also fills in a unique `id`.

````
```masteryls
{"id":"6b1d1b1e-3d9a-4c2a-9d3e-2f2a7c9a1b44", "title":"Submit your project repository", "type":"github-submission", "syncGrade":false, "autoGrade":false, "gradingCriteria":"- README documents how to build and run\n- Application code is organized into clear modules\n- Includes automated tests that cover core behavior" }
Submit the URL of your GitHub repository.
```
````

Parameters:

- `type: "github-submission"`
- `gradingCriteria` (string, required): rubric the repository's files are graded against by AI. Application code files are weighted over markdown files; large or binary files are skipped. If omitted, a submission scores 0 with "No grading criteria configured".
- `syncGrade` (bool): enables the manual "Submit to Gradebook" button after grading feedback.
- `autoGrade` (bool): controls posted-grade vs comment-only behavior in the linked gradebook.
- Body is the prompt/instructions shown to the learner.

Notes:

- The repository must be publicly accessible for MasteryLS to read its files.
- Grading is grounded strictly in the submitted repository's files; feedback cites real paths from the repo.

### 7.13 GitHub questions

What it does: Checks that learners understand the code in their own repository. The learner submits a public GitHub repository URL and presses **Generate questions**. MasteryLS reads the repository at its latest commit and the AI writes short-answer questions about the learner's actual code, each pointing to a file and quoting the code it asks about. The learner answers in their own words and presses **Submit answers**. The answers are graded against the same commit, with a score and feedback for each question; the overall score is the average. Use `github-submission` (7.12) when you want a code review instead.

Insert it with the **GitHub Questions** toolbar button.

````
```masteryls
{"id":"9c3f2a71-5d8e-4b6a-a1f0-2e7d4c9b8a13", "title":"Explain your chess server", "type":"github-questions", "questionCount":3, "maxAttempts":2, "syncGrade":true, "autoGrade":false, "gradingCriteria":"- How ChessService validates a move before applying it\n- How the DAO layer keeps SQL out of the services\n- How server errors become HTTP responses" }
Submit your repository. You'll get questions about your own code; answer them in your own words.
```
````

Parameters:

- `type: "github-questions"`
- `gradingCriteria` (string, required): what the questions cover. Each question targets one criterion.
- `questionCount` (number): questions per attempt, default 3 (max 10).
- `maxAttempts` (number): optional limit on attempts; without it, attempts are unlimited. Each attempt reads the latest commit and asks new questions; the latest graded attempt is the score.
- `syncGrade` / `autoGrade` (bool): same gradebook behavior as other interactions.
- Body is the instructions shown to the learner.

Notes:

- The repository must be public.
- The questions are tied to the commit they were written from, and grading only accepts the question set the server issued, so changing the questions in the browser doesn't work.
- Unsent answers are kept in the learner's browser, so a reload doesn't lose them.
- Learners (and staff observing them) can reopen the feedback from any earlier graded attempt with the **Attempt** menu above the feedback. This also works for `github-submission`.
- In **Show learner responses**, the arrows beside **Attempt N of M** step through each learner's earlier attempts (also for `github-submission`).
- Like the interview, MasteryLS records how much of each answer was pasted. Only staff see it, under **Show learner responses**, along with each question, answer, score, and feedback.
- MasteryLS also records how many times the learner left the page while answering (switched tabs, switched windows, or reloaded) and the total time away, plus how long the attempt took from generating the questions to submitting the answers. These show as staff-only chips ("Left page ×2 · 1m away", "Took 12m") under **Show learner responses**. Moving to another page of the course isn't counted, and the time taken includes any time away.

## 8) Course Settings (Detailed, including Repair tools)

Open: sidebar `Settings`.

<img src="settings.png" width="300" />

### Information section

- **Name**: short course handle.
- **Title**: display title in UI.
- **Description**: course summary.
- **Audience level**: who the course is written for (default **University student**; pick a suggestion such as *High school student* or *Graduate student*, or type your own). AI tools pitch generated topics, exams, quizzes, sections, feedback, and grading to this level.
- **State**: `published` or `unpublished`.
- **Delete Protected**: blocks destructive deletion.
- **GitHub account/repository**: source-of-truth repo location.
- **Content mirror** (optional): the address of a server that keeps an up-to-date copy of the course repository, such as `https://mirror.example.com`. When set, the course reads its content from `<mirror>/<account>/<repository>/…` instead of GitHub, so it keeps loading when GitHub is slow or down. Edits are still saved to GitHub, and after you save, your browser reads from GitHub for the rest of the session so you see your change right away. The mirror script in `install/repo-mirror` keeps such a copy up to date.
- **GitHub token** (editor): used for repository operations.
- **External references**: current linked external IDs (e.g., Canvas).

### Repair tools

1. **Reindex search**
   - Rebuilds topic search index from current course markdown.
   - Use after large content edits if search appears stale/incomplete.

2. **Repair progress**
   - Rebuilds enrollment progress summaries from durable progress records.
   - Use if displayed progress does not match the recorded learner activity.

3. **Summarize topics**
   - Uses AI to read each topic and replace its description with a detailed one-paragraph summary (about 150–250 words, pitched to the course's audience level), then commits `course.json` to GitHub once. The summary names the topic's key concepts, terms, and examples, what it assumes, and what it sets up, so AI tools that generate content for neighboring topics understand what this topic already covers.
   - Asks for confirmation first, because existing descriptions are overwritten. While it runs, a progress bar below the buttons shows how many topics are done (for example *Summarizing 4 of 20 topics…*) and which topic is being summarized.
   - Leaves unchanged: **stub** topics (their description is the prompt used to generate their content), **exam** topics (their description is shown to learners as the exam introduction), embedded/video topics, schedules, DRA and interview assessments, and topics with almost no content. A topic whose summary fails keeps its old description.
   - Requires your GitHub token.
   - To refresh a single topic's description instead, use **AI update topic description** in that topic's editor toolbar.

### People management

- **Manage editors**:
  - Add/remove course editors.
  - At least one editor must remain.
- **Manage learners**:
  - Enroll/remove learners from course enrollment.
  - Changes affect learner course access and related reporting.

### Save and delete behavior

- `Save changes` persists all modified settings and people assignments.
- `Delete course` is restricted (root+editor) and disabled when delete-protected.
- Deletion is destructive (course, repo linkage context, and related records).

## 9) Metrics

Open the **Metrics** tab in MasteryView (between **Roster** and **Pulses**). It is course-scoped — there is no course picker.

Metrics supports:

- A time range with quick presets (default: **last 24 hours**; also Last hour / Today / Last 7 days / custom)
- The **Term** chosen above the tabs (current term by default), plus a **Section** filter and a **learner** type-ahead to narrow the combined view
- A horizontal bar chart per topic (top 25) over the selected range showing **both views and active time** side by side (views = visits; time = total active time); each topic label links to that topic

Counts are aggregated in the database (no per-row download), and because topic views are de-duplicated to about one per 15 minutes per topic per learner, the counts read as view sessions rather than raw opens. Use it to identify engagement drop-offs and timing patterns. More metrics will be added over time.

## 10) Activity (Progress View)

<img src="../learnerTutorial/activity.png" width="600" />

Open from user menu `Activity`.

Features:

- Filter by event type, course, date window.
- Paginated server-side progress records.
- Grouped consecutive events for readability.
- Duration summaries and timestamp sorting.
- Direct navigation back to related course/topic.

Use it for user-level audit trails and behavior debugging.

## 11) Mastery View

Open from user menu or classroom toolbar.

<img src="../learnerTutorial/masteryView.png" width="600" />

Features:

- Course-level learner summary table.
- Search/pagination.
- Expand learner rows for detailed topic interaction coverage.
- Sort detail columns.
- From an individual learner mastery view, open **Pulses** and select **Feedback** to generate a learner-directed progress message. Root users, editors, and mentors can generate one; it is saved in the learner’s pulse history and is visible to the learner. The message uses the learner’s Canvas grades, assigned schedule and deadlines, mastery and interaction progress, recorded activity, attendance when enabled, and recent essay evidence when available. The history labels feedback entries separately from analysis pulses.
- For sync-enabled submissions:
  - manual `Submit to Gradebook`
  - `autoGrade` behavior respected.

Pulse archives are available from the MasteryView **Pulses** tab for course or section snapshots, and from the **Pulses** tab in an individual learner mastery view for that learner's **Learner Pulse History**. Course and section pulses use the term chosen in MasteryView's **Term** dropdown; a learner's pulses use their enrollment term. Each new pulse receives a database `pulseNumber`; staff edits update that pulse in place. Learner pulses use Canvas grades, the learner's assigned schedule and listed deadlines, mastery and interaction progress, recorded activity, attendance and check-in answers when enabled for their section, and a few recent essays paired with evaluator feedback when available. Course and section pulses combine roster-wide mastery/completion/time rollups with term-scoped progress-event summaries, bounded essay examples, term assignments and completion counts from each assigned schedule, attendance-session response tallies, and Canvas grade aggregates. Progress history is summarized inside Postgres, so taking a pulse does not send the full progress log to the browser. Canvas course grades are current standing; only assignments due during the selected term are used for term-specific assignment aggregates. Schedule dates are parsed from the published calendar and are authoritative for course deadlines; Canvas due timestamps are retained as gradebook metadata, with substantial mismatches flagged for review. Canvas timestamps are converted to the course calendar timezone (`America/Denver`) before comparison or display. Course/section pulse timing uses the course-wide base date. Learner pulse timing uses Canvas's `effective_due_dates` result for the exact learner, not a due date that may be embedded from another student's override. A learner extension is mentioned only when Canvas's effective date for that learner is later than the course date. Essay excerpts and recent events are bounded examples, while grade, attendance, activity, and deadline summaries are aggregated across the selected roster. Course and section pulses are staff-only and may identify learners. Course staff (root users and the course's editors and mentors) are excluded from course and section pulse learner metrics, attendance, activity, schedule completion, Canvas grade aggregates, and focus examples. Staff don't take their own pulses or get pulse reminders. Learners can create and view only their own learner pulses, including pulses written about them by staff. Root users, editors, and mentors can generate learner-directed feedback from the individual learner’s Pulses tab. The generated Markdown is stored as a learner pulse and marked as Feedback in the history; learners can view feedback written about them there. Trend charts use comparable indicator values from up to eight earlier pulses plus the current evidence, when those snapshots exist; older values are not inferred. Course and section charts only use snapshots created after course editors and mentors were excluded, so the learner cohort stays consistent. Mastery and topic counts use separate charts because they have different units. Generated pulse diagrams use fenced `mermaid` code blocks so they render in the Markdown preview; unfenced Mermaid output is repaired before saving.

## 12) Observe Mode (Root/Editor as Learner)

Start from Mastery View, or from a learner shown under an interaction's **Show learner responses** panel or an interview's **All evaluations** tab (the eye icon). Both of those panels can be filtered by **Term** and by **Learner** (type part of a name or email).

From Mastery View:

<img src="observeMode.png" width="600" />

1. Click `Observe` on learner row.
2. App routes to course as that learner.
3. Banner shows observed learner and read-only state.
4. Use `Exit observe` in banner to leave mode.

<img src="observing.png" width="600" />

Behavior:

- Read-only course interactions/submissions.
- Grade sync disabled while observing.
- Notes are visible as read-only in discussion.
- Observe session persists across refresh until exited.

## 13) How Content Is Stored in GitHub

MasteryLS course content is GitHub-backed:

- `course.json` stores modules, topics, and their metadata. During course registration, a missing `course.json` can be generated from `instruction/modules.md`.
- Topic markdown is the primary authored content.
- New schedule records store title, date range, section links, and GitHub `contentPath` in Supabase; schedule Markdown remains in GitHub. Legacy courses can still read `course.json` schedule files.
- Interaction definitions live directly inside topic markdown as `masteryls` fences.
- Added assets (images/files) are stored in repo and referenced by relative markdown paths.
- Editor commits update files in GitHub and commit history is visible from the editor.

<img src="gitHubRepo.png" width="600" />

Practical implications:

- Git history is your long-term content audit.
- File paths in topic metadata matter for rendering and linking.
- Keep interaction IDs stable once learners start submitting against them.

## 14) How Data Is Stored in Supabase

Supabase stores operational data and app state, including:

- **catalog**: course catalog entries and settings.
- **user/role**: users, permissions, editor/root rights.
- **enrollment**: learner-course enrollment, optional section assignment, UI settings, and cached progress summary.
- **term**, **schedule**, and **section**: course periods, schedule metadata, section rosters, schedule assignments, and per-section attendance settings.
- **attendance**: section sessions and check-in configuration.
- **progress**: append-only event/activity records, including submissions and attendance check-ins.
- **topic search index**: searchable topic content index data.
- **edge function workflows**: secure Canvas sync, URL validation, gradebook overview aggregation.

<img src="supabaseDb.png" width="600" />

Storage split model:

- **GitHub** = canonical course content/files.
- **Supabase** = users, permissions, enrollments, analytics, submissions, sync metadata.
- Schedule Markdown and other course authored content stay in GitHub; Supabase stores schedule records and their content paths.

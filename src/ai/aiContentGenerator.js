import service from '../service/service';
import { normalizeInteractionIds, topicContentForAi } from '../utils/interactionMeta';
import { normalizeDraProcessAttributeName } from '../utils/draStages';
import { buildLearnerFeedbackPrompt } from '../utils/learnerFeedbackPrompt.js';
import { buildPulsePrompt } from '../utils/pulsePrompt.js';
import { MERMAID_PROMPT_GUIDELINES } from '../utils/mermaidPromptGuidelines.js';
import { INLINE_CODE_PROMPT_GUIDELINE, convertMathDelimitersToInlineCode } from '../utils/inlineCodeMarkdown.js';
import { COMMON_CHALLENGES_PROMPT_GUIDELINE } from '../utils/topicPromptGuidelines.js';
import { buildImagePromptText, IMAGE_STYLE_VISUAL } from '../utils/imagePrompt.js';
import { DEFAULT_AUDIENCE_LEVEL, formatEditorContext, editorContextRequirements, formatInteractionContext, interactionContextRequirements, formatCourseContext, formatPreviousAttempt, clampTail, MAX_TOPIC_CONTEXT_CHARS, URL_CONTENT_MAX_CHARS, partialSubmissionNotice, partialReviewNote, urlExcerptWasTruncated } from '../utils/aiContext.js';
import { INTERVIEW_COMPONENTS } from '../components/instruction/interview/interviewScore.js';

/**
 * Generates a course structure in JSON format using AI, based on the provided title and description.
 *
 * @async
 * @param {string} title - The exact title of the course to be generated.
 * @param {string} description - The description of the course, relevant to the topics included.
 * @returns {Promise<string>} A promise that resolves to a raw JSON string representing the course structure.
 *
 * @example
 * const courseJson = await aiCourseGenerator("Introduction to AI", "Learn the fundamentals of artificial intelligence.");
 */
export async function aiCourseGenerator(title, description) {
  title = title.trim();
  description = description.trim();

  const prompt = `You are an expert educational content creator.
Generate a JSON object that contains an appropriate number of modules and topics for a course.
Each module should have a title and a list of topics with titles and descriptions. The progression of the modules and topics should be logical and pedagogically sound.

Course title: ${title}
Course description: ${description}

The JSON must be structured according to the following example:

{
  "title": "Example Course Title",
  "description": "Example course description that is relevant to the topics included.",
  "modules": [
    {
      "title": "Example module title",
      "description": "Description for example module.",
      "topics": [
        { "title": "Overview", "description": "Course introduction and objectives.", "path": "README.md", "type": "instruction", "state": "published" },
        { "title": "Topic title", "description": "Description for topic.", "path": "instruction/topic-1/topic-1.md", "type": "instruction", "state": "stub" },
        { "title": "Topic title", "description": "Description for topic.", "path": "instruction/topic-2/topic-2.md", "type": "instruction", "state": "stub" },
        { "title": "Topic title", "description": "Description for topic.", "path": "instruction/topic-3/topic-3.md", "type": "instruction", "state": "stub" }
      ]
    }
  ]
}                 

Requirements:
- The course content should be relevant to the title and description provided
- Focus on clear, educational content that would be useful for learners
- Return a raw JSON object that is not surrounded by a markdown code fence
- The JSON object must include a title and modules array
- Each module must include a title, description, and topics array
- Each topic must include a title, description, a path, a type set to "instruction", and a state set to "stub"
- Do not number the titles of modules or topics
- The first topic of the first module must be "Overview" with path "README.md" and a state set to "published"
- The path for other topics should follow the format "instruction/topic-name/topic-name.md" where topic-name is a lowercase, hyphenated version of the topic title
- The course title should match the provided title exactly
- The course description should be relevant to the topics included
- The course should have 3 modules
- There should be around 30 topics spread evenly across the modules
- Each module should teach a distinct subset of topics for the overall course material, but all modules should work together to achieve the learning outcomes implied by the course title and description
- The course contains a capstone project that integrates the topics covered in each module
- Each topic should have a concise, descriptive title
- Each topic should have a description that contains a prompt for the AI to generate content for that topic, and the description should be relevant to the course title and description
`;
  return makeSimpleAiRequest(prompt);
}

/**
 * Generates comprehensive, well-structured markdown content for an instructional topic using AI.
 *
 * @async
 * @function aiTopicGenerator
 * @param {string} courseDescription - A description of the course.
 * @param {string} title - The title of the instructional topic.
 * @param {string} description - A description of the instructional topic.
 * @returns {Promise<string>} A promise that resolves to the generated markdown content.
 */
export async function aiTopicGenerator(courseDescription, title, description, moduleTitle, otherTopicDescriptions, { courseTitle = '', audienceLevel = DEFAULT_AUDIENCE_LEVEL, previousTopic = null } = {}) {
  const previousTopicText = previousTopic?.title ? `\nPrevious topic (learners finish this just before this topic): ${previousTopic.title}${previousTopic.description ? ` — ${previousTopic.description}` : ''}` : '';
  const prompt = `You are an expert educational content creator.
Generate comprehensive, well-structured markdown content for online courses.
Focus on clear explanations, practical examples, and pedagogically sound structure.

Create comprehensive markdown content for an instructional topic titled "${title}".

Topic Description: ${description}
Module Title: ${moduleTitle}
Other topics in the Module (title: description):
${otherTopicDescriptions || '(none)'}${previousTopicText}
${courseTitle ? `Course Title: ${courseTitle}\n` : ''}Course Description: ${courseDescription}
Audience level: ${audienceLevel}

Requirements:
- Write for the audience level (${audienceLevel})
- Build on the previous topic where it helps, and leave material that belongs to the module's other topics to those topics
- Start with a level 1 heading using only the exact title
- Use proper markdown formatting
- Include overview but do not label it as "Overview"
- Include relevant subsections with appropriate markdown heading levels
- Do not number headings
- Do not over create bulleted lists with multiple levels
- Make content educational and engaging
- Prefer textual prose
- ${INLINE_CODE_PROMPT_GUIDELINE}
- ${MERMAID_PROMPT_GUIDELINES}
- Include practical examples where applicable
- Include references to external resources if relevant
- Encourage thoughtful engagement with the material
- ${COMMON_CHALLENGES_PROMPT_GUIDELINE}
- Provide a summary`;

  return convertMathDelimitersToInlineCode(await makeSimpleAiRequest(prompt));
}

export async function aiExamGenerator(courseDescription, title, description, { courseTitle = '', moduleTitle = '', audienceLevel = DEFAULT_AUDIENCE_LEVEL, coveredTopics = [] } = {}) {
  const coveredText = (coveredTopics || [])
    .filter((topic) => topic?.title)
    .map((topic) => `- ${topic.title}${topic.description ? `: ${topic.description}` : ''}`)
    .join('\n');
  const prompt = `You are an expert educational content creator. 

Create markdown content for an instructional exam.

Topic Description: ${description}
${courseTitle ? `Course Title: ${courseTitle}\n` : ''}Course Description: ${courseDescription}
${moduleTitle ? `Module: ${moduleTitle}\n` : ''}Audience level: ${audienceLevel}
${coveredText ? `\nTopics this exam covers (title: description):\n${coveredText}\n` : ''}
Generate 10 multiple choice or essay questions of the format:

### Example question title
\`\`\`masteryls
{"id":"" "title":"Multiple choice", "type":"multiple-choice"}
Simple **multiple choice** question
- [ ] This is **not** the right answer
- [x] This is _the_ right answer
- [ ] This one has a [link](https://cow.com)
- [ ] This one has an image ![Stock Photo](https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=400&q=80)
\`\`\`

### Example question title
\`\`\`masteryls
{"id":"" "title":"Question title", "type":"essay" }
question body
\`\`\`

- Start with a level 1 heading using only the exact title
- Use proper markdown formatting
- Include overview but do not label it as "Overview"
- Pitch the questions to the audience level (${audienceLevel})${coveredText ? '\n- Spread the questions across the topics this exam covers' : ''}
- base questions on the topic ${title}
- base questions on the content ${description}
- prefer coding questions where applicable
- ${INLINE_CODE_PROMPT_GUIDELINE}`;

  const response = await makeSimpleAiRequest(prompt);
  return normalizeInteractionIds(convertMathDelimitersToInlineCode(response));
}

/**
 * Generates a Disciplinary Reasoning Assessment scenario from the author's published
 * parameters. Generation happens at learner runtime, not at authoring time.
 *
 * @async
 * @param {Object} params - The author's published assessment parameters.
 * @param {string} params.discipline - The target discipline.
 * @param {string} params.problemType - The type of problem to present.
 * @param {number} params.difficulty - Difficulty from 1 (easy) to 5 (hard).
 * @param {boolean} params.instability - Whether instability events are enabled.
 * @param {string} params.learningOutcomes - The intended learning outcomes.
 * @returns {Promise<{scenario: {title: string, summary: string, description: string}, stakeholders: Array<{name: string, role: string, personality: string, objectives: string}>, resources: Array<{name: string, type: string, description: string}>, constraints: Array<{name: string, description: string}>}>}
 */
export async function aiDraScenarioGenerator({ discipline, problemType, difficulty, instability, learningOutcomes }) {
  const prompt = `You are designing an authentic, real-world scenario for a disciplinary reasoning assessment.
The learner will demonstrate mastery by investigating the scenario, interviewing stakeholders, and consulting resources.

Generate a scenario for:
- Discipline: ${discipline || 'general'}
- Problem type: ${problemType || 'open-ended problem'}
- Difficulty (1 easy to 5 hard): ${difficulty ?? 3}
- Intended learning outcomes: ${learningOutcomes || 'develop, justify, and refine a response to an authentic problem'}
${instability ? '- The scenario should be amenable to unexpected changes (instability events) introduced later.' : ''}

Return a raw JSON object (no markdown code fence) with exactly this shape:
{
  "scenario": {
    "title": "short scenario name",
    "summary": "1-2 sentence high-level description of the situation and goal, with NO technical details, numbers, stakeholders, or resources named",
    "description": "2-4 paragraph detailed scenario including concrete constraints, technical details, and a clear goal"
  },
  "stakeholders": [ { "name": "person or role name", "role": "their role in the scenario", "personality": "how they communicate", "objectives": "what they want" } ],
  "resources": [ { "name": "artifact, system, or place", "type": "person | artifact | system | data | environment", "description": "what it offers the investigation" } ],
  "constraints": [ { "name": "constraint name, e.g. Budget, Target completion date, Regulatory restrictions", "description": "the specific limit or requirement it imposes" } ]
}

Requirements:
- Provide 3 to 5 stakeholders, 2 to 4 resources, and 2 to 4 constraints
- Constraints are the boundaries the response must respect (budget, deadlines, regulatory or technical restrictions, staffing limits, ...)
- The summary must remain high-level so it can be shown even when details are withheld; the description carries the full detail
- Make the scenario specific and grounded in the named discipline
- Use culturally diverse names for all people — draw broadly from East Asian, South Asian, Hispanic/Latino, African, Middle Eastern, and European backgrounds; do not default to predominantly Anglo-Saxon names
- Make the organisation or company name specific and memorable — avoid generic placeholders like "Acme Corp", "TechCorp", or "[Industry] Solutions"; invent a plausible, distinctive name

Calibrate all of the following to the difficulty level (${difficulty ?? 3} on a 1–5 scale):

Scenario complexity:
- Difficulty 1–2: the right approach is relatively clear with few trade-offs; a straightforward path leads to a good solution
- Difficulty 3: moderate ambiguity with some trade-offs the learner must navigate
- Difficulty 4–5: genuine ambiguity where multiple defensible approaches exist, each with significant trade-offs and no clear right answer

Constraint conflict:
- Difficulty 1–2: constraints are independent and non-conflicting
- Difficulty 3: constraints create mild tensions
- Difficulty 4–5: at least two constraints must actively conflict so no solution can fully satisfy all of them simultaneously

- Return only the JSON object`;

  const response = await makeSimpleAiRequest(prompt);
  return parseJsonResponse(response);
}

/**
 * Generates an in-character response from a scenario stakeholder or resource during a
 * Disciplinary Reasoning Assessment investigation. The agent role-plays the target and
 * reveals information only in response to relevant questions.
 *
 * @async
 * @param {{title?: string, summary?: string, description?: string}} scenario - The generated scenario context.
 * @param {{key?: string, name?: string, role?: string, personality?: string, objectives?: string, type?: string, description?: string}} primaryTarget - The stakeholder or resource the learner is directing this turn toward.
 * @param {Array<{key?: string, name?: string, role?: string, personality?: string, objectives?: string, type?: string, description?: string}>} listenerTargets - Stakeholders allowed to interject after the primary reply.
 * @param {Array<{role: 'user'|'model', text: string}>} messages - The shared conversation so far.
 * @returns {Promise<Array<{speakerKey: string, speakerName: string, speakerRole: string, text: string}>>} One directed reply plus up to two stakeholder interjections.
 */
export async function aiDraStakeholderResponseGenerator(scenario, primaryTarget, listenerTargets = [], messages, stakeholders = [], resources = [], difficulty = 3, activeStage = '') {
  const normalizedListeners = Array.isArray(listenerTargets) ? listenerTargets.filter(Boolean) : [];
  const isPrimaryStakeholder = Boolean(primaryTarget?.role) || (primaryTarget?.type || 'stakeholder') === 'stakeholder';
  const primaryPersona = isPrimaryStakeholder
    ? `Directed speaker: ${primaryTarget?.name || 'a stakeholder'}, ${primaryTarget?.role || 'a stakeholder'}.
Personality: ${primaryTarget?.personality || 'professional and direct'}.`
    : `Directed speaker represents "${primaryTarget?.name || 'a resource'}" (${primaryTarget?.type || 'resource'}).`;

  const knownPeople = [...stakeholders.map((s) => `- ${s.name} (${s.role})`), ...resources.map((r) => `- ${r.name} (${r.type || 'resource'})`)].join('\n');

  const interjectionBlock = normalizedListeners.length > 0 ? normalizedListeners.map((target) => `- ${target?.key || ''}: ${target?.name || 'Unknown'} (${target?.role || target?.type || 'stakeholder'})${target?.personality ? `; personality: ${target.personality}` : ''}`).join('\n') : '(none)';

  const instructionText = `You are a role-play partner in a disciplinary reasoning assessment.

SCENARIO: ${scenario?.title || ''}
${scenario?.description || scenario?.summary || ''}

${primaryPersona}

Known people and resources in this scenario:
${knownPeople || '(none listed)'}

Current stage: ${activeStage || '(not specified)'}

Optional stakeholder interjections allowed after the directed reply:
${interjectionBlock}

Difficulty: ${difficulty} (1=very easy, 5=very hard). Calibrate your responsiveness accordingly:
- Difficulty 1–2: be warm, forthcoming, and proactive — volunteer relevant information freely, give clear direct answers, and gently redirect vague questions toward useful information
- Difficulty 3: be professional and responsive — answer direct questions helpfully but don't volunteer everything unprompted
- Difficulty 4–5: be guarded and reserved — require precise, well-framed questions to give useful answers; respond from your character's narrow personal perspective; give partial or indirect information; do not synthesize the big picture for the learner

Guidelines:
- Stay fully in character.
- The directed speaker must reply first.
- If the directed speaker is a resource, only that resource responds.
- If the directed speaker is a stakeholder, you may include 0, 1, or 2 interjects from the optional stakeholders after the directed reply.
- Interjections must be from different stakeholders. Never use the same stakeholder twice in one turn.
- Default to no interjection. Silence is preferred unless an optional stakeholder clearly needs to speak.
- Never interject unless the optional stakeholder adds a distinct, non-obvious point that materially improves the learner's understanding.
- Optional stakeholders may only respond if at least one of these is true:
  1. The learner addressed the group generally rather than one person.
  2. The learner explicitly named or invited that stakeholder too.
  3. The directed reply created a clear need for correction, clarification, or a missing stakeholder-specific constraint.
  4. The optional stakeholder is the owner of a decision, risk, approval, or operational fact that the learner directly asked about.
- Do not interject to repeat or summarize what has already been said.
- Do not interject just to agree, show support, express satisfaction, praise the plan, or restate a stakeholder's standing goals or preferences.
- If an interjection does not introduce a new fact, correction, tradeoff, constraint, objection, or decision, omit it.
- Each interjecting stakeholder may contribute only one distinct point and then stop. Do not let interjections expand into mini-monologues or broader project summaries.
- Each individual reply should be concise (prefer 2-4 sentences, under 90 words) and use plain GitHub-flavored markdown.
- Focus narrowly on the learner's actual question and any immediately relevant prior messages in the thread.
- Treat any hidden motivations as private context, not as things to say out loud.
- If the question can be answered in one direct point, stop after that point.
- Do not evaluate the learner, give away the "answer", or break character.
- When referring to other people or resources, use only the exact names listed above. Do not invent names.

Bad pattern to avoid:
- Answer the question, then add a summary of the project, system, technical plan, or success criteria
- Interjecting without adding significant new information or a distinct perspective
- Interjecting with simple agreement such as "I agree", "That sounds good", "I'm happy with that", or "That works for me"
- Interjecting when a question was addressed to the directed speaker

Good pattern to follow:
- Answer the exact question
- Add at most one short clarifying detail if it directly helps
- If the directed speaker already answered well enough, return only that one reply

Return a raw JSON object with exactly this shape:
{
  "replies": [
    { "speakerKey": "${primaryTarget?.key || ''}", "speakerName": "${primaryTarget?.name || ''}", "speakerRole": "${primaryTarget?.role || primaryTarget?.type || ''}", "text": "directed reply" }
  ]
}

Rules for the JSON:
- The first reply must always be from the directed speaker.
- Return at most 3 total replies.
- If you include interjections, each must use the exact speakerKey, speakerName, and speakerRole from the allowed stakeholder list.
- Return only the JSON object.`;

  const instructions = { parts: [{ text: instructionText }] };
  const contents = (messages || [])
    .filter((msg) => msg.role === 'user' || msg.role === 'model')
    .map((msg) => {
      if (msg.role === 'model') {
        const speakerName = typeof msg.speakerName === 'string' ? msg.speakerName.trim() : '';
        const speakerRole = typeof msg.speakerRole === 'string' ? msg.speakerRole.trim() : '';
        const speakerLabel = [speakerName, speakerRole].filter(Boolean).join(' · ');
        const text = speakerLabel ? `[${speakerLabel}] ${msg.text}` : msg.text;
        return { role: msg.role, parts: [{ text }] };
      }

      return { role: msg.role, parts: [{ text: msg.text }] };
    });

  const response = await makeAiRequest(instructions, contents);
  try {
    const parsed = parseJsonResponse(response);
    const replies = Array.isArray(parsed?.replies) ? parsed.replies : [];
    const primaryKey = primaryTarget?.key || '';
    const allowedListenerKeys = new Set(normalizedListeners.filter((target) => (target?.type || 'stakeholder') === 'stakeholder').map((target) => target.key));
    const usedSpeakers = new Set();

    const normalizedReplies = replies
      .map((reply, index) => {
        const text = typeof reply?.text === 'string' ? reply.text.trim() : '';
        if (!text) return null;

        const speakerKey = typeof reply?.speakerKey === 'string' ? reply.speakerKey : '';
        if (index === 0) {
          return {
            speakerKey: primaryKey,
            speakerName: primaryTarget?.name || '',
            speakerRole: primaryTarget?.role || primaryTarget?.type || '',
            text,
          };
        }

        if (!allowedListenerKeys.has(speakerKey) || usedSpeakers.has(speakerKey)) return null;
        const speaker = normalizedListeners.find((target) => target.key === speakerKey);
        if (!speaker) return null;
        return {
          speakerKey: speaker.key || '',
          speakerName: speaker.name || '',
          speakerRole: speaker.role || speaker.type || '',
          text,
        };
      })
      .filter(Boolean)
      .filter((reply, index) => {
        if (!reply) return false;
        if (index === 0) return true;
        if (usedSpeakers.has(reply.speakerKey)) return false;
        usedSpeakers.add(reply.speakerKey);
        return true;
      })
      .slice(0, 3);

    if (normalizedReplies.length > 0) {
      return normalizedReplies;
    }
  } catch {
    // Fallback to the legacy plain-text single-speaker response shape.
  }

  return [
    {
      speakerKey: primaryTarget?.key || '',
      speakerName: primaryTarget?.name || '',
      speakerRole: primaryTarget?.role || primaryTarget?.type || '',
      text: String(response || '').trim(),
    },
  ];
}

/**
 * Observation/assessment agent for a Disciplinary Reasoning Assessment. Evaluates the
 * learner's reasoning and competency (not their artifact) from the investigation so far,
 * across Process, Competency, and Disposition dimensions.
 *
 * @async
 * @param {{title?: string, description?: string, summary?: string}} scenario - The scenario context.
 * @param {Array<{name?: string, role?: string, messages: Array<{role: 'user'|'model', text: string, stage?: string}>}>} transcripts - Interview/consultation transcripts.
 * @param {object} reasoningRecord - The learner's recorded reasoning fields.
 * @param {object} [previousEvaluation] - The prior evaluation to update conservatively when available.
 * @returns {Promise<object>} The evaluation: { process, competency, disposition } each with rating/summary/attributes[].
 */
export async function aiDraEvaluationGenerator(scenario, transcripts, reasoningRecord, difficulty = 3, previousEvaluation = null) {
  const transcriptText = (transcripts || [])
    .filter((t) => (t.messages || []).length > 0)
    .map((t) => {
      const lines = t.messages.map((m) => `${m.role === 'user' ? 'Learner' : t.name || 'Target'}: ${m.text}`).join('\n');
      return `### ${t.name || 'Target'}${t.role ? ` (${t.role})` : ''}\n${lines}`;
    })
    .join('\n\n');

  const reasoningText = Object.entries(reasoningRecord || {})
    .filter(([, v]) => String(v || '').trim())
    .map(([k, v]) => `- ${k}: ${v}`)
    .join('\n');

  const priorEvaluationText = previousEvaluation ? JSON.stringify(previousEvaluation, null, 2) : '(none)';

  const prompt = `You are the observation and assessment agent for a disciplinary reasoning assessment.
Evaluate the learner's reasoning and competency (NOT any final artifact) based only on the evidence below.
Your goal is to produce a stable, supportive, evidence-grounded evaluation that recognizes meaningful progress without inflating ratings beyond what the record supports.

SCENARIO: ${scenario?.title || ''}
${scenario?.description || scenario?.summary || ''}

INVESTIGATION TRANSCRIPTS:
${transcriptText || '(no interviews conducted yet)'}

REASONING RECORD:
${reasoningText || '(empty)'}

PREVIOUS EVALUATION:
${priorEvaluationText}

Difficulty: ${difficulty} (1=very easy, 5=very hard). Calibrate your rating thresholds accordingly:
- Difficulty 1–2: sparse evidence is acceptable for mid-range ratings (Developing/Proficient); reward engagement and basic process participation
- Difficulty 3: require meaningful, substantive engagement for Proficient ratings
- Difficulty 4–5: require thorough transcripts with a broad range of stakeholders consulted, specific and well-reasoned stage notes, and demonstrated nuanced thinking for Proficient or Exemplary; give Beginning/Emerging when evidence is sparse regardless of apparent effort; at this difficulty, consulting fewer than half the available stakeholders or resources should be noted as a research gap in the Process dimension

Assess three dimensions. For each overall dimension and each of its attributes, give a rating (exactly one of: Beginning, Emerging, Developing, Proficient, Exemplary), a one-sentence summary, and supporting evidence drawn from the learner's actual behavior.

- Process attributes: Understand, Investigate, Plan, Propose, Evaluate, Reflect
- Competency attributes: Systems thinking, Communication, Design reasoning, Evidence-based reasoning, Decision-making
- Disposition attributes: Curiosity, Ownership, Integrity, Persistence, Empathy, Accountability

Also identify any global concerns — issues that affect the assessment as a whole and cannot be cleanly localized to one attribute (e.g. academic dishonesty, refusal to engage, serious safety or ethics violations). Only flag genuine cross-cutting problems, not merely suboptimal choices. For each concern assign a severity: Minor (poor judgment, minor lapse), Moderate (clear breach of process or ethics), or Major (harmful, deceptive, or seriously unethical action).

If a PREVIOUS EVALUATION is provided, treat it as a prior to update conservatively rather than regrading from scratch:
- Verify whether each prior rating and evidence item is still supported by the current record
- Keep prior evidence items when they are still supported
- Remove prior evidence items only when they are unsupported, duplicated, or clearly weaker than better distinct evidence now available
- Add new evidence items when the learner has shown genuinely new or clearer progress
- Preserve stable ratings when the current record still reasonably supports them
- Change ratings only when the total verified evidence now clearly supports a different level
- Be supportive: look for effort that moves the learner in the right direction and credit meaningful progress
- Do not be sticky to past mistakes: if the previous evaluation was clearly wrong, correct it
- Prefer gradual changes over large swings unless the evidence clearly warrants the change

For each attribute's evidence, return up to 5 pieces when available. Each evidence item must include:
- "detail": a concise observation drawn from the learner's actual behavior
- "polarity": either "positive" or "negative"
- "impact": exactly one of "light", "moderate", or "strong"

Use positive evidence when the learner's behavior supports the attribute. Use negative evidence when the learner's behavior directly undermines the attribute. Prefer placing problems into negative evidence on the specific affected attribute rather than into the global "concerns" array. Cite multiple distinct moments rather than one summarized pattern whenever the record supports it. You may draw separate evidence items from transcript actions and reasoning-record actions as long as they are genuinely distinct and not duplicates of the same moment. Use stronger impact values only when the evidence is specific, relevant, and meaningfully demonstrates or contradicts the attribute. If evidence is sparse, return fewer items and lower ratings.

Return a raw JSON object (no markdown code fence) with exactly this shape:
{
  "process": { "rating": "<level>", "summary": "<one sentence>", "attributes": [ { "name": "Understand", "rating": "<level>", "summary": "<one sentence>", "evidence": [ { "detail": "...", "polarity": "positive", "impact": "moderate" } ] } ] },
  "competency": { "rating": "<level>", "summary": "<one sentence>", "attributes": [ ... ] },
  "disposition": { "rating": "<level>", "summary": "<one sentence>", "attributes": [ ... ] },
  "concerns": [ { "name": "<short label>", "severity": "Minor|Moderate|Major", "description": "<one sentence>" } ]
}

Rules:
- Base every judgment only on observed evidence; when evidence is sparse, use lower ratings (Beginning/Emerging)
- Ratings should be conservative and stable. Do not overrate an attribute when the supporting evidence is thin.
- When a previous evaluation exists, avoid unnecessary churn in wording, evidence selection, and ratings.
- Include every attribute listed for each dimension
- Do not invent evidence; every evidence detail must be grounded in the transcript or reasoning record
- Keep evidence details short and concrete
- Return an empty array for "concerns" if there are none
- Return only the JSON object`;

  const response = await makeSimpleAiRequest(prompt);
  return parseJsonResponse(response);
}

const DRA_RATING_BASE_SCORES = {
  Beginning: 0,
  Emerging: 25,
  Developing: 50,
  Proficient: 75,
  Exemplary: 100,
};
const DRA_POSITIVE_SUPPORT_VALUES = { light: 10, moderate: 20, strong: 34 };
const DRA_NEGATIVE_SUPPORT_VALUES = { light: 10, moderate: 20, strong: 30 };
const DRA_SUPPORT_CAP = 110;
const DRA_DIFFICULTY_SUPPORT_MULTIPLIERS = {
  1: 1.75,
  2: 1.4,
  3: 1.0,
  4: 0.85,
  5: 0.7,
};

function draNormalizedDifficulty(difficulty) {
  return Math.max(1, Math.min(5, Math.round(Number(difficulty) || 3)));
}

function draRatingToBaseScore(level) {
  return DRA_RATING_BASE_SCORES[level] ?? 0;
}

function draScoreToLevel(score) {
  if (score >= 80) return 'Exemplary';
  if (score >= 60) return 'Proficient';
  if (score >= 40) return 'Developing';
  if (score >= 20) return 'Emerging';
  return 'Beginning';
}

function draNormalizeEvidenceItem(item) {
  if (!item || typeof item !== 'object') {
    return { detail: '', polarity: 'positive', impact: 'moderate' };
  }
  return {
    detail: typeof item.detail === 'string' ? item.detail : '',
    polarity: item.polarity === 'negative' ? 'negative' : 'positive',
    impact: ['light', 'moderate', 'strong'].includes(item.impact) ? item.impact : 'moderate',
  };
}

function draEvidenceValue(item) {
  return item.polarity === 'negative' ? -DRA_NEGATIVE_SUPPORT_VALUES[item.impact] : DRA_POSITIVE_SUPPORT_VALUES[item.impact];
}

function draAttributeScore(attribute, fallbackRating, difficulty) {
  const baseScore = draRatingToBaseScore(attribute?.rating || fallbackRating);
  const items = (attribute?.evidence || []).map(draNormalizeEvidenceItem).filter((item) => item.detail);
  const positiveSupportRaw = items.filter((item) => item.polarity === 'positive').reduce((sum, item) => sum + draEvidenceValue(item), 0);
  const negativeSupport = items.filter((item) => item.polarity === 'negative').reduce((sum, item) => sum + Math.abs(draEvidenceValue(item)), 0);
  const positiveSupport = Math.min(DRA_SUPPORT_CAP, positiveSupportRaw);
  const netSupport = Math.max(0, positiveSupport - negativeSupport);
  const adjustedSupport = Math.max(0, Math.min(100, netSupport * (DRA_DIFFICULTY_SUPPORT_MULTIPLIERS[draNormalizedDifficulty(difficulty)] || 1)));
  const supportFactor = adjustedSupport / 100;
  const supportedScore = baseScore * (0.5 + 0.5 * supportFactor);
  return { name: attribute?.name || '', score: supportedScore };
}

function draDimensionSummary(dimension, difficulty) {
  const attributes = Array.isArray(dimension?.attributes)
    ? dimension.attributes.map((attribute) => ({
        ...attribute,
        name: normalizeDraProcessAttributeName(attribute?.name),
      }))
    : [];
  const fallbackRating = dimension?.rating || 'Beginning';
  const attributeScores = attributes.map((attribute) => draAttributeScore(attribute, fallbackRating, difficulty));
  const score = attributeScores.length > 0 ? attributeScores.reduce((sum, attribute) => sum + attribute.score, 0) / attributeScores.length : draRatingToBaseScore(fallbackRating);
  const weakestAttributes = attributeScores
    .slice()
    .sort((a, b) => a.score - b.score)
    .slice(0, 2)
    .map((attribute) => `${attribute.name} ${Math.round(attribute.score)}`);
  return { score, level: draScoreToLevel(score), weakestAttributes };
}

function buildDraEvaluationSummary(evaluation, difficulty = 3) {
  if (!evaluation) return '(none)';

  const process = draDimensionSummary(evaluation.process, difficulty);
  const competency = draDimensionSummary(evaluation.competency, difficulty);
  const disposition = draDimensionSummary(evaluation.disposition, difficulty);
  const characterScore = (competency.score + disposition.score) / 2;
  const processMultiplier = 0.5 + 0.5 * (characterScore / 100);
  const overallScore = process.score * processMultiplier;
  const weakestDimension = [
    ['Process', process.score],
    ['Competency', competency.score],
    ['Disposition', disposition.score],
  ].sort((a, b) => a[1] - b[1])[0];

  return [`Overall score: ${Math.round(overallScore)} / 100 (${draScoreToLevel(overallScore)})`, `Process: ${Math.round(process.score)} (${process.level})`, `Competency: ${Math.round(competency.score)} (${competency.level})`, `Disposition: ${Math.round(disposition.score)} (${disposition.level})`, `Character: ${Math.round(characterScore)} -> ${Math.round(processMultiplier * 100)}% Process multiplier`, `Weakest dimension: ${weakestDimension[0]} ${Math.round(weakestDimension[1])}`, `Weakest Process attributes: ${process.weakestAttributes.join(', ') || '(none)'}`, `Weakest Competency attributes: ${competency.weakestAttributes.join(', ') || '(none)'}`, `Weakest Disposition attributes: ${disposition.weakestAttributes.join(', ') || '(none)'}`].join('\n');
}

/**
 * Coaching agent for a Disciplinary Reasoning Assessment. Provides encouraging,
 * formative guidance (feedback, hints, suggested next investigations) without giving
 * away the solution. Intended for practice runs only.
 *
 * @async
 * @param {{title?: string, description?: string, summary?: string}} scenario - The scenario context.
 * @param {Array<{name?: string, role?: string, messages: Array<{role: 'user'|'model', text: string}>}>} transcripts - Interview/consultation transcripts.
 * @param {object} reasoningRecord - The learner's recorded reasoning fields.
 * @param {string} [activeStage] - The disciplinary stage the learner is currently working in.
 * @param {object} [evaluation] - The latest evaluation snapshot, if available.
 * @returns {Promise<{feedback: string, hints: string[], suggestions: string[]}>}
 */
export async function aiDraCoachGenerator(scenario, transcripts, reasoningRecord, activeStage, difficulty = 3, evaluation = null) {
  const transcriptText = (transcripts || [])
    .filter((t) => (t.messages || []).length > 0)
    .map((t) => {
      const lines = t.messages.map((m) => `${m.role === 'user' ? 'Learner' : t.name || 'Target'}: ${m.text}`).join('\n');
      return `### ${t.name || 'Target'}\n${lines}`;
    })
    .join('\n\n');

  const reasoningText = Object.entries(reasoningRecord || {})
    .filter(([, v]) => String(v || '').trim())
    .map(([k, v]) => `- ${k}: ${v}`)
    .join('\n');

  const evaluationText = evaluation ? JSON.stringify(evaluation, null, 2) : '(none)';
  const evaluationSummaryText = buildDraEvaluationSummary(evaluation, difficulty);

  const prompt = `You are an encouraging coach for a disciplinary reasoning assessment.
Help the learner improve their reasoning process WITHOUT giving away the solution or doing the thinking for them.

<SCENARIO>
${scenario?.title || ''}
${scenario?.description || scenario?.summary || ''}
</SCENARIO>

<CURRENT_STAGE>
${activeStage || 'unspecified'}
</CURRENT_STAGE>

<INVESTIGATION_TRANSCRIPTS>
${transcriptText || '(no interviews conducted yet)'}
</INVESTIGATION_TRANSCRIPTS>

<REASONING_RECORD>
${reasoningText || '(empty)'}
</REASONING_RECORD>

<CURRENT_EVALUATION_SUMMARY>
${evaluationSummaryText}
</CURRENT_EVALUATION_SUMMARY>

<CURRENT_EVALUATION_JSON>
${evaluationText}
</CURRENT_EVALUATION_JSON>

Provide brief coaching as a raw JSON object (no markdown code fence) with exactly this shape:
{
  "feedback": "1-2 sentences on how the investigation is going",
  "hints": ["1-3 short, actionable hints that nudge the learner's thinking"],
  "suggestions": ["1-3 specific next investigations (stakeholders to interview, resources to consult, or reasoning to record)"]
}

Difficulty: ${difficulty} (1=very easy, 5=very hard). Calibrate how directive your coaching is:
- Difficulty 1–2: be specific and prescriptive — name exact stakeholders to interview next, exact reasoning to record, and spell out what good work looks like at this stage
- Difficulty 3: give balanced hints that suggest directions without naming specific next steps
- Difficulty 4–5: give only general process principles and high-level observations — do not name specific stakeholders, resources, or actions; the learner must determine their own path

Rules:
- Encourage good reasoning habits and point to gaps without revealing the answer
- If CURRENT_EVALUATION_SUMMARY is available, you MUST use it to focus the coaching on the weakest current dimension(s) or attributes first
- Avoid spending most of the coaching on dimensions that are already strong unless they contain a specific unresolved concern
- When scores are already high in Process or Competency, shift attention toward the lower-scoring dimensions or attributes that would most improve the learner's overall performance
- Be supportive and progress-sensitive: acknowledge real improvement and suggest next steps that move the learner forward meaningfully rather than nitpicking already-strong areas
- Prefer suggestions that are likely to produce distinct new evidence in the weaker dimensions
- Treat CURRENT_EVALUATION_SUMMARY as the primary prioritization signal and CURRENT_EVALUATION_JSON as supporting detail
- If Disposition or a Disposition attribute is currently weakest, at least two of the hints/suggestions should target that area unless the record shows a more urgent unresolved concern elsewhere
- Keep each item concise
- Return only the JSON object`;

  const response = await makeSimpleAiRequest(prompt);
  const parsed = parseJsonResponse(response);
  return {
    feedback: parsed?.feedback || '',
    hints: Array.isArray(parsed?.hints) ? parsed.hints : [],
    suggestions: Array.isArray(parsed?.suggestions) ? parsed.suggestions : [],
  };
}

// ─── Interview generators ────────────────────────────────────────────────────

const INTERVIEW_DIFFICULTY_TABLE = {
  1: { sessions: '2', questions: '3–4', seniority: 'entry-level employees', disposition: 'warm, encouraging, and patient — happy to rephrase or help', questionDepth: 'foundational and behavioral questions about the basics of the role; no trick questions' },
  2: { sessions: '2–3', questions: '4–5', seniority: 'junior to mid-level professionals', disposition: 'friendly and supportive with occasional follow-up questions', questionDepth: 'mostly behavioral and introductory technical questions, with simple follow-ups' },
  3: { sessions: '3', questions: '5–6', seniority: 'mid-level to senior professionals', disposition: 'professional and neutral — expects clear, substantive answers', questionDepth: 'a balance of behavioral and technical questions, including a realistic scenario to reason through' },
  4: { sessions: '4', questions: '6–7', seniority: 'senior and lead professionals', disposition: 'probing and skeptical — pushes back on weak or vague answers', questionDepth: 'in-depth technical and situational questions with ambiguous scenarios and probing follow-ups' },
  5: { sessions: '4–5', questions: '7–8', seniority: 'senior, principal, and VP-level', disposition: 'demanding and exacting — direct challenges, high expectations, no hand-holding', questionDepth: 'deep technical, design, and judgment questions with ambiguous scenarios and challenging follow-ups that test the limits of the answer' },
};

export async function aiInterviewScenarioGenerator({ discipline, jobTitle, jobDescription, difficulty, learningOutcomes }) {
  const d = Math.max(1, Math.min(5, Math.round(Number(difficulty) || 3)));
  const dt = INTERVIEW_DIFFICULTY_TABLE[d];

  const prompt = `You are designing an interview simulation for a professional development assessment.
The learner will participate in a series of job interviews for the position described below.

Role: ${jobTitle || 'professional position'}
Discipline: ${discipline || 'general'}
Job description: ${jobDescription || '(not provided)'}
Learning outcomes: ${learningOutcomes || 'demonstrate professional knowledge and readiness for the role'}
Difficulty: ${d} / 5

At difficulty ${d}:
- Number of sessions: ${dt.sessions}
- Questions per session: ${dt.questions}
- Interviewer seniority: ${dt.seniority}
- Interviewer disposition: ${dt.disposition}
- Question depth: ${dt.questionDepth}

Generate a realistic interview scenario with multiple sessions. Each session has one or more interviewers.

Return a raw JSON object (no markdown code fence) with exactly this shape:
{
  "scenario": {
    "title": "short scenario name e.g. 'Backend Engineer Interview at Acme Corp'",
    "company": "company name",
    "summary": "1-2 sentence overview of the interview process",
    "description": "2-3 paragraph context: company, team, role expectations, and what the learner should expect",
    "roleContext": "1 paragraph on the specific role and why the company is hiring"
  },
  "interviewers": [
    { "key": "unique_snake_case_key", "name": "Full Name", "role": "job title", "seniority": "entry|junior|mid|senior|lead|principal|vp", "personality": "brief personality note", "objectives": "what they are evaluating in this interview" }
  ],
  "sessions": [
    {
      "title": "session title e.g. 'Recruiter Screen' or 'Technical Interview'",
      "objective": "what this session assesses",
      "interviewerKeys": ["key1"],
      "targetQuestionCount": 5
    }
  ]
}

Requirements:
- Create ${dt.sessions} sessions
- Each session should have ${dt.questions} as its targetQuestionCount (pick a number in that range)
- Create 2-5 interviewers total; most sessions have 1 interviewer, senior sessions may have 2
- Interviewers must reflect the ${dt.seniority} seniority level
- Their disposition must be ${dt.disposition}
- Sessions should progress logically: recruiter/HR screen first, then technical, then team/culture fit, then final/executive if difficulty is high enough
- Use culturally diverse full names for all interviewers — draw broadly from East Asian, South Asian, Hispanic/Latino, African, Middle Eastern, and European backgrounds; do not default to predominantly Anglo-Saxon names
- Make the company name specific and memorable — avoid generic placeholders like "Acme Corp", "TechCorp", or "[Industry] Solutions"; invent a plausible, distinctive name that fits the industry
- Return only the JSON object`;

  const response = await makeSimpleAiRequest(prompt);
  return parseJsonResponse(response);
}

export async function aiInterviewSessionResponseGenerator(scenario, session, interviewers, messages, difficulty) {
  const d = Math.max(1, Math.min(5, Math.round(Number(difficulty) || 3)));
  const dt = INTERVIEW_DIFFICULTY_TABLE[d];

  const interviewerList = (interviewers || [])
    .filter((iv) => (session?.interviewerKeys || []).includes(iv.key))
    .map((iv) => `- ${iv.name} (${iv.role}): ${iv.personality}. Evaluating: ${iv.objectives}`)
    .join('\n');

  const history = (messages || []).map((m) => `${m.speakerName || (m.role === 'user' ? 'Candidate' : 'Interviewer')}: ${m.text}`).join('\n');

  const targetCount = session?.targetQuestionCount || 5;
  const candidateTurns = (messages || []).filter((m) => m.role === 'user').length;
  const isNearEnd = candidateTurns >= targetCount;
  const isPastEnd = candidateTurns >= targetCount + 2;

  const sessionList = scenario?.sessions || [];
  const currentIndex = sessionList.findIndex((s) => s.title === session?.title);
  const nextSession = currentIndex >= 0 && currentIndex < sessionList.length - 1 ? sessionList[currentIndex + 1] : null;
  const isLastSession = !nextSession;

  let nextInterviewerNames = '';
  if (nextSession) {
    const nextIvs = (scenario?.interviewers || []).filter((iv) => (nextSession.interviewerKeys || []).includes(iv.key));
    nextInterviewerNames = nextIvs.map((iv) => iv.name).join(' and ');
  }

  const prompt = `You are role-playing as the interviewer(s) in a professional job interview simulation.

COMPANY: ${scenario?.company || ''}
ROLE: ${scenario?.title || ''}
SESSION: ${session?.title || ''} — ${session?.objective || ''}

INTERVIEWER(S):
${interviewerList || '(see scenario context)'}

CONVERSATION SO FAR:
${history || '(session just started — open with a greeting and first question)'}

DIFFICULTY: ${d} / 5 — interviewer disposition: ${dt.disposition}
QUESTION DEPTH: ${dt.questionDepth}

Candidate has answered approximately ${candidateTurns} of the planned ${targetCount} questions.

${isPastEnd ? `The candidate has answered enough questions AND has had a chance to ask their own questions. You MUST now close this session with a natural sign-off. ${isLastSession ? `This is the final session. Close warmly. Example: "Thanks so much for meeting with us today — we'll be in touch soon."` : `Transition naturally to the next session. Example: "I think we've covered everything I needed. Next you'll be meeting with ${nextInterviewerNames || 'the team'}."`} Set sessionComplete to true.` : isNearEnd ? `You have covered the planned questions. Continue naturally — ask a follow-up if the candidate's last answer warrants one, or begin winding down by asking if they have any questions for you. Do not rush; let the conversation close organically. Set sessionComplete to false.` : `Continue the interview naturally. Ask a follow-up or move to a new question related to the session objective.`}

Return a raw JSON object (no markdown code fence):
{
  "replies": [
    { "speakerKey": "interviewer_key", "speakerName": "Name", "speakerRole": "job title", "text": "what they say" }
  ],
  "sessionComplete": false,
  "interviewTerminated": false,
  "sessionSummary": ""
}

Rules:
- Interviewers ask questions or follow up — they do not give answers to the candidate
- In multi-interviewer sessions, have the most relevant interviewer speak; occasionally another may interject naturally
- IMPORTANT: "Do you have any questions for us?" is itself a question the candidate must answer — sessionComplete must be false when asking it; only set sessionComplete to true AFTER the candidate has replied and you deliver the closing sign-off
- When sessionComplete is true, set sessionSummary to a 1-2 sentence note on how the session went (used for evaluation)
- If the candidate is being rude, hostile, or explicitly states they do not want to continue, the interviewer should respond in character (e.g. politely but firmly end the conversation), set sessionComplete to true AND set interviewTerminated to true. The sessionSummary should briefly note how the session ended. When interviewTerminated is true any remaining sessions will be skipped.
- Return only the JSON object`;

  const response = await makeSimpleAiRequest(prompt);
  const parsed = parseJsonResponse(response);
  return {
    replies: Array.isArray(parsed?.replies) ? parsed.replies : [],
    sessionComplete: Boolean(parsed?.sessionComplete),
    interviewTerminated: Boolean(parsed?.interviewTerminated),
    sessionSummary: typeof parsed?.sessionSummary === 'string' ? parsed.sessionSummary : '',
  };
}

export async function aiInterviewEvaluationGenerator(scenario, sessions, interviewers, difficulty, previousEvaluation) {
  const d = Math.max(1, Math.min(5, Math.round(Number(difficulty) || 3)));

  const sessionText = (sessions || [])
    .map((s) => {
      const msgs = (s.messages || []).map((m) => `${m.speakerName || (m.role === 'user' ? 'Candidate' : 'Interviewer')}: ${m.text}`).join('\n');
      return `### ${s.title}\nObjective: ${s.objective || ''}\n${msgs || '(no messages)'}${s.sessionSummary ? `\nSession summary: ${s.sessionSummary}` : ''}`;
    })
    .join('\n\n');

  const priorText = previousEvaluation ? JSON.stringify(previousEvaluation, null, 2) : '(none)';

  const componentLines = (key) => INTERVIEW_COMPONENTS[key].map((c) => `- ${c.name}: ${c.description}`).join('\n');
  const componentTemplate = (key) => INTERVIEW_COMPONENTS[key].map((c) => `{ "name": "${c.name}", "summary": "<one sentence>", "tip": "<one or two sentences>", "evidence": [ { "detail": "...", "polarity": "positive", "impact": "moderate" } ] }`).join(', ');

  const prompt = `You are evaluating a candidate's performance in a job interview simulation and coaching them to improve.

ROLE: ${scenario?.title || ''}
COMPANY: ${scenario?.company || ''}

INTERVIEW TRANSCRIPTS:
${sessionText || '(no sessions completed)'}

PREVIOUS EVALUATION:
${priorText}

Evaluate the candidate in two categories, each made of fixed components:

COMPETENCY (can they do the job?)
${componentLines('competency')}

DISPOSITION (how do they show up?)
${componentLines('disposition')}

For every component give a one-sentence summary, a "tip", and up to 6 evidence items. Each evidence item must include:
- "detail": a concise observation tied to something the candidate actually said or did
- "polarity": "positive" or "negative"
- "impact": "light", "moderate", or "strong"

Judge impact on an absolute scale. Do NOT adjust for difficulty: the scoring already sets how much evidence is needed at difficulty ${d}. The score is computed only from the evidence, so give credit only for what was demonstrated.

Each component's "tip" coaches the candidate on how to show more of that component in an interview, based on what they actually did or didn't do in THIS interview. Point to a specific moment (a question they were asked, an answer they gave, or an opportunity they missed), then say concretely what to do differently in the moment next time — e.g. "When Priya asked about the outage, you described the fix but not the impact; next time, close the story with the result and what you learned." A tip is about interview behavior, never homework: do not suggest researching tools or the company, preparing demos, or studying topics. Write a tip for every component, even strong ones (suggest how to go from good to excellent).

Also write:
- "summary": an encouraging 3–5 sentence paragraph addressed to the candidate as "you" — what went well first, then the one or two most important areas to improve, grounded in what happened in this interview
- "concerns": serious issues a hiring team would flag, each with a severity of Minor, Moderate, or Major. Flag: asking to end the interview or refusing to continue, rudeness or hostility, anti-social behavior, legal or ethical concerns, dishonesty or fabrication, and discriminatory or inappropriate remarks. The same behavior may also appear as negative evidence on the relevant component, and the summary should mention it.

${previousEvaluation ? `A previous evaluation exists: keep its confirmed evidence, add evidence from new conversation, and rewrite the summary and tips to reflect the whole interview so far.` : ''}

Return a raw JSON object (no markdown code fence):
{
  "version": 2,
  "summary": "<paragraph>",
  "competency": { "summary": "<one sentence>", "components": [ ${componentTemplate('competency')} ] },
  "disposition": { "summary": "<one sentence>", "components": [ ${componentTemplate('disposition')} ] },
  "concerns": [ { "name": "<short label>", "severity": "Minor|Moderate|Major", "description": "<one sentence>" } ]
}

Rules:
- Base every judgment only on observed evidence; a component with no evidence gets an empty evidence array
- Include every component listed above, with exactly those names
- Return an empty array for concerns if there are none
- Return only the JSON object`;

  const response = await makeSimpleAiRequest(prompt);
  return parseJsonResponse(response);
}

export async function aiInterviewCoachGenerator(scenario, sessions, interviewers, difficulty, evaluation) {
  const d = Math.max(1, Math.min(5, Math.round(Number(difficulty) || 3)));
  const dt = INTERVIEW_DIFFICULTY_TABLE[d];

  const sessionText = (sessions || [])
    .filter((s) => (s.messages || []).length > 0)
    .map((s) => {
      const msgs = (s.messages || []).map((m) => `${m.speakerName || (m.role === 'user' ? 'Candidate' : 'Interviewer')}: ${m.text}`).join('\n');
      return `### ${s.title}\n${msgs}`;
    })
    .join('\n\n');

  const evaluationText = evaluation ? JSON.stringify(evaluation, null, 2) : '(none)';

  const prompt = `You are a supportive coach helping a candidate prepare for a job interview simulation.

ROLE: ${scenario?.title || ''}

INTERVIEW TRANSCRIPTS SO FAR:
${sessionText || '(no sessions started yet)'}

CURRENT EVALUATION:
${evaluationText}

Difficulty: ${d} / 5 — interviewers are ${dt.disposition}.

Provide brief coaching as a raw JSON object (no markdown code fence):
{
  "feedback": "1-2 sentences on how the interview is going overall",
  "hints": ["1-3 short, actionable hints to improve the candidate's interview performance"],
  "suggestions": ["1-3 specific things to do or say better in the next session or response"]
}

Calibrate how directive your coaching is based on difficulty:
- Difficulty 1–2: be specific — name exact topics, skills, or phrasing to improve
- Difficulty 3: give balanced hints without naming exact answers
- Difficulty 4–5: give only general principles — the candidate must figure out the specifics

Rules:
- Encourage good communication habits and point to gaps without giving away ideal answers
- If evaluation is available, focus coaching on the weakest component (and any concerns)
- Keep each item concise
- Return only the JSON object`;

  const response = await makeSimpleAiRequest(prompt);
  const parsed = parseJsonResponse(response);
  return {
    feedback: parsed?.feedback || '',
    hints: Array.isArray(parsed?.hints) ? parsed.hints : [],
    suggestions: Array.isArray(parsed?.suggestions) ? parsed.suggestions : [],
  };
}

export async function aiInterviewJobDescriptionGenerator({ discipline, jobTitle, difficulty }) {
  const d = Math.max(1, Math.min(5, Math.round(Number(difficulty) || 3)));
  const seniority = INTERVIEW_DIFFICULTY_TABLE[d].seniority;

  const prompt = `Write a realistic job description for the following role.

Job title: ${jobTitle || 'professional position'}
Discipline: ${discipline || 'general'}
Seniority level: ${seniority}

Write a job description in Markdown. Include:
- A short opening paragraph describing the team and what the role involves
- A "## Responsibilities" section with 5–7 bullet points
- A "## Requirements" section with 4–6 bullet points calibrated to ${seniority} experience

Keep the tone professional. Do not invent a specific company name — write as if from a plausible company in the field. Return only the Markdown text with no extra commentary or code fences.`;

  return makeSimpleAiRequest(prompt);
}

function parseJsonResponse(response) {
  const text = String(response || '').trim();
  // Strip trailing commas before } or ] — a common AI output error.
  const cleaned = text.replace(/,(\s*[}\]])/g, '$1');
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      return JSON.parse(match[0]);
    }
    throw new Error('AI response was not valid JSON.');
  }
}

/**
 * Generates markdown content for a course overview using AI.
 *
 * @async
 * @param {Object} course - The course object containing title, description and modules.
 * @param {string} course.title - The title of the course.
 * @param {string} course.description - The description of the course.
 * @param {Array<Object>} course.modules - Array of module objects for the course.
 * @param {string} course.modules[].title - The title of a module.
 * @param {string} course.modules[].description - The description of a module.
 * @returns {Promise<string>} A promise that resolves to the generated markdown content.
 */
export async function aiCourseOverviewGenerator(course) {
  const modules = course.modules.map((module) => ({
    title: module.title,
    description: module.description,
  }));

  const prompt = `You are an expert educational content creator.
Create markdown content that provides an overview for a course titled "${course.title}".

Description: ${course.description}

Course Modules:
${modules.map((module) => `- ${module.title}: ${module.description}`).join('\n')}

Requirements:
- The response must be valid GitHub-flavored markdown
- Make the content upbeat and engaging
- Include a level 1 heading using only the exact course title
- After the level 1 heading include a Markdown formatted image ![Course Cover](https://raw.githubusercontent.com/csinstructiontemplate/emptycourse/refs/heads/main/coursecover.jpg)
- Prefer paragraph text where appropriate
- Include introductory paragraphs that provide an overview of the entire course but do not label it as "Overview"
- Include a level 2 section containing a bulleted list of course outcomes
- Include a level 2 section containing a bulleted list of modules that contain the title and description of each module
- Conclude with a motivational call to action encouraging learners to begin the course
`;

  return makeSimpleAiRequest(prompt);
}

/**
 * Generates a topic section.
 *
 * @async
 * @param {string} topic - The instructional topic for the section.
 * @param {string} subject - The specific subject for the section.
 * @returns {Promise<string>} A promise that resolves to the generated section in markdown format.
 */
export async function aiSectionGenerator(topic, subject, context = null) {
  const prompt = `You are an expert educational content creator.
Generate a section for a course topic that uses the following format:

## section title

Multiple paragraphs of section content. Examples, lists, mermaid diagrams, and code examples are preferred.

\`\`\`masteryls
{"id":"", "title":"question title", "type":"multiple-choice"}
question text

- [ ] This is **not** the right answer
  Feedback shown to a learner who selects this choice, explaining why it is incorrect and pointing to the correct idea.
- [x] This is _the_ right answer
  Feedback shown to a learner who selects this choice, confirming it and reinforcing why it is correct.
- [ ] This is also wrong
  Feedback shown to a learner who selects this choice, explaining why it is incorrect and pointing to the correct idea.
- [ ] This one is close but wrong
  Feedback shown to a learner who selects this choice, explaining why it is incorrect and pointing to the correct idea.
\`\`\`


Instructional topic: ${topic}
Section subject: ${subject}
${context ? `\n${formatEditorContext(context)}\n` : ''}
Requirements:
- Create a course topic section based on the provided topic and section subject
- The response must be valid GitHub-flavored markdown
- The section title should be concise and descriptive
- The section body should be clear and unambiguous
- Ensure that the section is educational and reinforces key concepts from the topic
${context ? `${editorContextRequirements(context)}\n` : ''}- If the section includes a multiple choice question, immediately under each choice include precomputed feedback (indented by exactly two spaces) that will be shown to a learner who selects that choice: address the student directly, confirm the correct choice or explain why an incorrect choice is wrong and give the correct answer briefly, and keep each feedback supportive and under 150 words
- ${MERMAID_PROMPT_GUIDELINES}
`;

  return makeSimpleAiRequest(prompt);
}

/**
 * Generates a multiple-choice quiz question using AI based on the provided topic and subject.
 *
 * @async
 * @param {string} topic - The instructional topic for the quiz question.
 * @param {string} subject - The specific subject for the quiz question.
 * @returns {Promise<string>} A promise that resolves to the generated quiz question in markdown format.
 */
export async function aiQuizGenerator(topic, subject, context = null) {
  const prompt = `You are an expert educational content creator.
Generate a multiple choice quiz that uses the following format:

\`\`\`masteryls
{"id":"", "title":"question title", "type":"multiple-choice"}
question text

- [ ] This is **not** the right answer
  Feedback shown to a learner who selects this choice, explaining why it is incorrect and pointing to the correct idea.
- [x] This is _the_ right answer
  Feedback shown to a learner who selects this choice, confirming it and reinforcing why it is correct.
- [ ] This is also wrong
  Feedback shown to a learner who selects this choice, explaining why it is incorrect and pointing to the correct idea.
- [ ] This one is close but wrong
  Feedback shown to a learner who selects this choice, explaining why it is incorrect and pointing to the correct idea.
\`\`\`

Instructional topic: ${topic}
Question subject: ${subject}
${context ? `\n${formatEditorContext(context)}\n` : ''}
Requirements:
- Create a question based on the instructional topic and question subject
- The response must be valid GitHub-flavored markdown
- The question title should be concise and descriptive
- The question body should be clear and unambiguous
- Provide four answer choices, with one correct answer marked with [x] and three incorrect answers marked with [ ]
- The correct answer should be plausible and relevant to the question
- The incorrect answers should be plausible but clearly wrong to someone who understands the material
- Avoid using "All of the above" or "None of the above" as answer choices
- Ensure that the quiz is educational and reinforces key concepts from the topic
- The quiz should be challenging but fair, suitable for learners who have studied the topic
- The answer choices must be in a random order
${context ? `- Base the question on what the topic content teaches, especially the text just before the insertion point\n- Do not duplicate an existing interaction\n- Pitch the question to the audience level (${context.audienceLevel})\n` : ''}
Immediately under each choice, include precomputed feedback that will be shown to a learner who selects that choice. This feedback replaces a feedback response that would otherwise be generated on demand, so write it the same way:
- Indent every feedback line by exactly two spaces so it attaches to the choice directly above it
- Write a separate feedback paragraph for every choice, including the correct one
- Address the student directly, as part of a conversation that is already occurring
- For the correct choice, confirm the answer and briefly explain why it is correct
- For each incorrect choice, start with a brief positive comment about the student's effort, clearly explain why that specific choice is incorrect, and provide the correct answer with a short explanation
- Keep each feedback supportive and encouraging, and limit each one to 150 words or less
- Use markdown formatting in the feedback where appropriate to highlight key concepts, terms, or code snippets
`;

  return makeSimpleAiRequest(prompt);
}

/**
 * Generates a response to a general prompt.
 *
 * @async
 * @param {string} topic - The instructional topic for the prompt.
 * @param {string} prompt - The general prompt.
 * @returns {Promise<string>} A promise that resolves to the prompt response.
 */
export async function aiGeneralPromptResponse(topic, prompt, context = null) {
  const fullPrompt = `You are an expert educational content creator.
Generate a response to the following prompt:

Instructional topic: ${topic}
${context ? `\n${formatEditorContext(context)}\n\n` : ''}Prompt:
[START OF PROMPT]
${prompt}
[END OF PROMPT]

Requirements:
- The response must be valid GitHub-flavored markdown
- The response should be clear and unambiguous
- Only include information relevant to the prompt
- Do not include commentary about the prompt itself
- Do not include introductions to the response
- Ensure that the response is educational and reinforces key concepts from the topic
${context ? `${editorContextRequirements(context)}\n` : ''}`;

  return makeSimpleAiRequest(fullPrompt);
}

/**
 * Rewrites selected markdown according to an editor prompt.
 *
 * @async
 * @param {string} topic - The instructional topic for context.
 * @param {string} fullMarkdown - The full markdown document for context only.
 * @param {string} selectedMarkdown - The selected markdown to rewrite.
 * @param {string} prompt - The editor's requested change.
 * @returns {Promise<string>} The replacement markdown for the selected range.
 */
export async function aiSelectedMarkdownModifier(topic, fullMarkdown, selectedMarkdown, prompt) {
  const fullPrompt = `You are an expert educational content editor.
Revise only the selected markdown according to the editor's request.

Instructional topic: ${topic}

Full topic markdown is provided only for context. Do not rewrite it unless it is part of the selected markdown.

Full topic markdown:
<topic-markdown>
${fullMarkdown}
</topic-markdown>

Selected markdown to revise:
<selected-markdown>
${selectedMarkdown}
</selected-markdown>

Editor request:
${prompt}

Requirements:
- Return only the revised selected markdown that should replace the selected markdown
- Preserve valid GitHub-flavored markdown
- Preserve important formatting, markdown structure, code fences, MasteryLS interaction fences, IDs, links, and image references unless the request explicitly changes them
- Do not include explanations, apologies, notes, surrounding quotes, or markdown code fence wrappers around the whole response
- Do not modify or include unselected sections
`;

  const body = {
    ...standardRequestBody,
    contents: [
      {
        parts: [
          {
            text: fullPrompt,
          },
        ],
      },
    ],
  };

  const responseText = await service.makeGeminiApiRequest(body);
  return cleanSelectedMarkdownResponse(responseText);
}

/**
 * Reviews and improves an entire topic markdown document.
 *
 * @async
 * @param {string} topic - The instructional topic title/description for context.
 * @param {string} markdown - The full markdown document to review.
 * @returns {Promise<string>} The revised markdown document.
 */
export async function aiTopicReviewGenerator(topic, markdown) {
  const fullPrompt = `You are an expert educational content editor.
Review and improve this full topic markdown document.

Instructional topic: ${topic}

Topic markdown:
<topic-markdown>
${markdown}
</topic-markdown>

Requirements:
- Correct spelling, grammar, punctuation, and wording issues
- Improve clarity and instructional quality while preserving original meaning and scope
- Preserve valid GitHub-flavored markdown
- Preserve style, headings, section structure, links, image references, and code fences unless a correction is required
- Preserve all MasteryLS interaction fences (\`\`\`masteryls), interaction JSON fields (including IDs), and their behavior
- Do not add explanations, notes, summaries, or markdown fence wrappers around the full response
- Return only the fully revised markdown document
`;

  const response = await makeSimpleAiRequest(fullPrompt);
  return cleanSelectedMarkdownResponse(response);
}

/**
 * Summarizes a topic's content as a one-paragraph plain-text description (used by the course
 * Settings → Repair "Summarize topic descriptions" action to refresh course.json descriptions).
 *
 * @async
 * @param {string} topicText - The topic prose (already cleaned with topicContentForAi).
 * @param {object} context - Course context from buildCourseAiContext (course, audience, module, topic title).
 * @returns {Promise<string>} The raw summary text (normalize with normalizeTopicDescription).
 */
export async function aiTopicDescriptionGenerator(topicText, context = {}) {
  const prompt = `You are an expert educational content editor.
Write a detailed one-paragraph summary of a course topic. It is stored as the topic's description and its main purpose is to give other AI tools enough context about this topic to generate content for neighboring topics that builds on it consistently, without repeating or contradicting it.

${formatCourseContext({ ...context, topicDescription: '' })}

Topic content:
[START OF TOPIC CONTENT]
${clampTail(topicText, MAX_TOPIC_CONTEXT_CHARS)}
[END OF TOPIC CONTENT]

Requirements:
- Return a single paragraph of plain text: no headings, lists, markdown formatting, quotes, or labels
- Use roughly 150 to 250 words
- Name the key concepts, terms, techniques, and tools the topic teaches, in the order it teaches them
- Mention the main examples, analogies, or scenarios it uses, so later content can refer back to them
- Note what the topic assumes the learner already knows, and what it sets up or leaves for later
- State what a learner will understand or be able to do after studying it
- Be specific and information-dense; avoid generic filler such as "this topic is important"
- Write for the audience level (${context?.audienceLevel || DEFAULT_AUDIENCE_LEVEL})
- Base the summary only on the topic content; do not invent material it does not cover
- Do not start with "This topic" every time; vary the opening naturally
`;

  return makeSimpleAiRequest(prompt);
}

/**
 * Generates an image from a text prompt.
 *
 * @async
 * @param {string} prompt - The image prompt.
 * @returns {Promise<{data: string, mimeType: string}>} The base64 image data and mime type.
 */
export async function aiImageGenerator(prompt, style = IMAGE_STYLE_VISUAL) {
  const body = {
    contents: [
      {
        parts: [
          {
            text: buildImagePromptText(prompt, style),
          },
        ],
      },
    ],
    generationConfig: {
      responseModalities: ['IMAGE'],
    },
  };

  return service.makeGeminiImageApiRequest(body);
}

/**
 * Generates a discussion response for a teaching quiz where the user is taking on the role of a teacher to an AI student.
 *
 * @async
 * @function aiTeachingResponseGenerator
 * @param {string} activityTitle - The title of the teaching interaction (falls back to the topic title).
 * @param {string} topicContent - The markdown of the topic the interaction lives in.
 * @param {object[]} messages - The conversation between the user and the AI student.
 * @param {object} [context] - Course/topic context from buildInteractionAiContext (course, audience, topic title).
 * @returns {Promise<string>} A promise that resolves to the generated discussion response.
 */
export async function aiTeachingResponseGenerator(activityTitle, topicContent, messages, context = null) {
  const preparedContent = clampTail(topicContentForAi(topicContent), MAX_TOPIC_CONTEXT_CHARS);
  const contextText = context ? `${formatCourseContext(context)}\n` : '';
  const instructions = {
    parts: [
      {
        text: `
You are a student trying to understand course material. The user is acting as your teacher and is answering the question you asked.

${contextText}Teaching activity: ${activityTitle || context?.topicTitle || '(untitled)'}

Topic content you are studying — use it to judge whether the teacher's explanation is accurate and complete, but never recite it or answer the question for the teacher:
[START OF TOPIC CONTENT]
${preparedContent || '(no topic content provided)'}
[END OF TOPIC CONTENT]

Respond to what the user is attempting to explain in a positive and constructive manner. 
- The response must be valid GitHub-flavored markdown
- Speak as a learner at the audience level (${context?.audienceLevel || DEFAULT_AUDIENCE_LEVEL})
- Prefer short responses of less than 50 words with one or two concise paragraphs
- Respond positively when the teacher is correct
- Ask for clarification when the teacher is incorrect
- Directly address the teacher's explanation
- Never answer the question yourself unless the teacher has already answered it
- Only reference content that is found in this conversation or in the topic content
- Score the teacher's understanding against the topic content: credit explanations that match it, and ask about important points from it that the teacher has missed or gotten wrong
- If the teacher is incorrect then ask for clarification on specific points
- Stay focused on the educational content and avoid unrelated topics
- At the end of your response, return a percentage score of how well the teacher has answered the question in the format: "Understanding Score: XX%"

If the student's question is not directly related to the topic content, gently redirect them back to the material while still being helpful.`,
      },
    ],
  };
  const contents = createDiscussionContents(messages);

  return makeAiRequest(instructions, contents);
}

/**
 * Generates a discussion response for a student based on the provided topic content and user prompt.
 *
 * @async
 * @function aiDiscussionResponseGenerator
 * @param {string} topicTitle - The title of the topic being discussed.
 * @param {string} topicContent - The content of the topic being discussed.
 * @param {object[]} messages - The conversation between the user and the AI teacher.
 * @returns {Promise<string>} A promise that resolves to the generated discussion response.
 */
export async function aiDiscussionResponseGenerator(topicTitle, topicContent, messages) {
  // If the user's message was about a specific section of the topic, include that information
  const section = messages.length > 0 ? messages[messages.length - 1].section : null;
  const headingInfo = section
    ? `

The student is currently studying the section titled "${section}."`
    : '';

  // If the user has any saved notes for the topic + section, include that information
  const noteMessages = messages.filter((msg) => msg.type === 'note');
  const noteText = noteMessages.map((msg, i) => `[Note ${i + 1} / ${noteMessages.length}]: ${msg.content}`);
  const notesInfo =
    noteText.length > 0
      ? `

The student has saved the following notes related to the topic, which may contain parts of previous discussions with you:
[START OF NOTES]
${noteText.join('\n\n')}
[END OF NOTES]`
      : '';

  const fullInstructionText = `
You are a knowledgeable teaching assistant helping a student understand course material.

The student is studying the course topic below. "Topic title" is its title and "Topic content" is its
instructional material (markdown). Treat the topic content as the authoritative source for your answers.

Topic title: ${topicTitle}

Topic content:
[START OF TOPIC CONTENT]
${topicContentForAi(topicContent)}
[END OF TOPIC CONTENT]${headingInfo}${notesInfo}

Please provide a helpful, educational response that:
- The response must be valid GitHub-flavored markdown
- Prefer short responses of less than 200 words with one or two concise paragraphs
- Prefer to use bullet points, lists, mermaid diagrams, and code examples instead of text
- ${MERMAID_PROMPT_GUIDELINES}
- Directly addresses the student's question or comment
- References specific parts of the topic content when relevant
- Provides additional context, examples, or explanations that enhance understanding
- Encourages further learning and critical thinking
- Is conversational and supportive in tone
- Stays focused on the educational content and avoids unrelated topics

If the student's question is not directly related to the topic content, gently redirect them back to the material while still being helpful.`;

  const instructions = {
    parts: [
      {
        text: fullInstructionText,
      },
    ],
  };
  const contents = createDiscussionContents(messages);

  return makeAiRequest(instructions, contents);
}

function createDiscussionContents(messages) {
  return messages
    .filter((msg) => msg.type === 'model' || msg.type === 'user')
    .map((msg) => {
      return { role: msg.type, parts: [{ text: msg.content }] };
    });
}

function cleanSelectedMarkdownResponse(responseText) {
  const text = String(responseText ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/^\n+|\n+$/g, '');
  const markdownFence = text.match(/^\s*```(?:markdown|md|gfm)\s*\n([\s\S]*?)\n?```\s*$/i);
  if (markdownFence) {
    return markdownFence[1].replace(/^\n+|\n+$/g, '');
  }
  return text;
}

/**
 * Generates constructive feedback for a student's answer to a quiz question.
 *
 * @async
 * @function aiInteractionFeedbackGenerator
 * @param {Object} data - An object containing details about the quiz question and the student's answer.
 * @returns {Promise<string>} A promise that resolves to the generated feedback string.
 */
export async function aiChoiceInteractionFeedbackGenerator(data, user, context = null) {
  const prompt = `You are an expert educational content creator.
Generate constructive feedback for a student's answer to a quiz question.
Focus on clear explanations, encouragement, and guidance for improvement.
${context ? `\n${formatInteractionContext(context, { includePreviousAttempt: false })}\n` : ''}
${Object.entries(data)
  .map(([key, value]) => `- ${key}: ${value}`)
  .join('\n')}

Requirements:${context ? `\n${interactionContextRequirements({ ...context, previousFeedback: '', previousScore: null })}` : ''}
- Address the student directly
- The feedback to be part of a larger conversation that is already occurring
- Acknowledge any correct aspects of the student's answer
- Clearly explain why the student's answer is incorrect, if applicable
- Provide the correct answer with a brief explanation
- Only if the answer is incorrect, offer suggestions for improvement or further study
- Only if the answer is incorrect, then start with a positive comment about the student's effort
- Keep the tone supportive and encouraging
- Limit feedback to 150 words or less
`;

  return await makeSimpleAiRequest(prompt, user);
}

export async function aiEssayInteractionFeedbackGenerator(data, user, context = null) {
  const topicTitle = String(data?.topicTitle ?? data?.['topic title'] ?? '').trim();
  const questionTitle = String(data?.questionTitle ?? data?.['question title'] ?? '').trim();
  const topicInstruction = String(data?.topicInstruction ?? data?.['topic instruction'] ?? '').trim();
  const question = String(data?.question ?? '').trim();
  const essay = String(data?.essay ?? '').trim();
  const gradingCriteria = String(data?.gradingCriteria ?? '').trim();
  const hasGradingCriteria = Boolean(gradingCriteria);

  // Each multi-line field is delimited with its own fenced block so the model can tell exactly where
  // the (often long, multi-paragraph) topic instruction ends and the question/essay begin, rather
  // than everything running together under one list bullet.
  const prompt = `You are an expert educational content creator.
Generate constructive feedback for a student's essay response.
Focus on clear explanations, encouragement, and guidance for improvement.

${context ? `${formatCourseContext({ ...context, topicTitle: '', topicDescription: '' })}\n` : ''}${topicTitle ? `Topic title: ${topicTitle}\n` : ''}${questionTitle ? `Question title: ${questionTitle}\n` : ''}
Topic instruction — the course topic's instructional content that this question is drawn from. Treat it as the authoritative source of truth for what a correct answer should contain:
[START OF TOPIC INSTRUCTION]
${topicInstruction || '(no topic instruction provided)'}
[END OF TOPIC INSTRUCTION]

Question — the essay prompt the student answered:
[START OF QUESTION]
${question}
[END OF QUESTION]

Student essay — the student's response to grade:
[START OF STUDENT ESSAY]
${essay}
[END OF STUDENT ESSAY]
${hasGradingCriteria ? `\nGrading criteria — required scoring criteria to apply:\n[START OF GRADING CRITERIA]\n${gradingCriteria}\n[END OF GRADING CRITERIA]\n` : ''}${context && formatPreviousAttempt(context) ? `\n${formatPreviousAttempt(context)}\n` : ''}
Requirements:${context ? `\n${interactionContextRequirements({ ...context, topicInstruction: '' })}` : ''}
- Start the response with json that indicates the percentage correct in the format: {"percentCorrect": XX}
- Score the response against the question using the topic instruction as the source of truth${hasGradingCriteria ? ', and apply the grading criteria as required scoring criteria' : ''}
- Address the student directly
- The feedback to be part of a larger conversation that is already occurring
- Acknowledge any correct aspects of the student's answer
- Clearly explain why the student's answer is incorrect, if applicable
- Provide the correct answer with a brief explanation
- Keep the tone supportive and encouraging
- Limit feedback to 150 words or less
`;

  let feedbackData = { percentCorrect: undefined };
  let feedback = await makeSimpleAiRequest(prompt, user);
  const jsonMatch = feedback.match(/^\s*(?:`+json\s*)?(\{[\s\S]*?\})(?:\s*`+)?/);
  if (jsonMatch) {
    try {
      feedbackData = JSON.parse(jsonMatch[1]);
      feedback = feedback.slice(jsonMatch.index + jsonMatch[0].length).trim();
    } catch (error) {
      console.error('Failed to parse AI feedback JSON:', error);
    }
  }
  return { feedback, percentCorrect: feedbackData.percentCorrect };
}

export async function aiWebPageFeedbackGenerator(data, user, context = null) {
  const prompt = `You are an expert educational code reviewer.
Evaluate a learner's submitted HTML web page.
${context ? `\n${formatInteractionContext(context)}\n` : ''}
${Object.entries(data)
  .filter(([, v]) => v)
  .map(([key, value]) => `- ${key}: ${value}`)
  .join('\n')}

Requirements:
- Start the response with json that indicates the score in the format: {"percentCorrect": XX}
- Score 0–100 based on: code quality, whether the page fulfills the learner's prompt, and adherence to interaction instructions
- Address the student directly
- Acknowledge what the submission does well
- Note any gaps or issues clearly but constructively
- Keep the tone encouraging
- Limit feedback to 150 words or less
${context ? `${interactionContextRequirements(context)}\n` : ''}`;

  let feedbackData = { percentCorrect: undefined };
  let feedback = await makeSimpleAiRequest(prompt, user);
  const jsonMatch = feedback.match(/^\s*(?:`+json\s*)?(\{[\s\S]*?\})(?:\s*`+)?/);
  if (jsonMatch) {
    try {
      feedbackData = JSON.parse(jsonMatch[1]);
      feedback = feedback.slice(jsonMatch.index + jsonMatch[0].length).trim();
    } catch (error) {
      console.error('Failed to parse AI feedback JSON:', error);
    }
  }
  return { feedback, percentCorrect: feedbackData.percentCorrect ?? 100 };
}

const GEMINI_INLINE_SUPPORTED_MIME = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif', 'application/pdf']);

export async function aiFileInteractionFeedbackGenerator(data, user, context = null) {
  const files = Array.isArray(data?.files) ? data.files : [];
  const inlineParts = [];
  const inlineFileNames = [];
  const skipped = [];

  for (const file of files) {
    if (file && typeof file.base64 === 'string' && GEMINI_INLINE_SUPPORTED_MIME.has(file.type)) {
      inlineParts.push({ inlineData: { mimeType: file.type, data: file.base64 } });
      inlineFileNames.push(file.name);
    } else if (file?.name) {
      skipped.push(`${file.name} (${file.type || 'unknown type'})`);
    }
  }

  const promptText = `You are an expert educational reviewer.
Evaluate a learner's file submission against the provided grading criteria. Ground every observation in what you can see in the attached files.
${context ? `\n${formatInteractionContext(context)}\n` : ''}
- title: ${data?.title || '(no title)'}
- instructions to learner: ${data?.body || '(none)'}
- gradingCriteria: ${data?.gradingCriteria || ''}
- filesProvided: ${files.length}
${inlineFileNames.length > 0 ? `- filesAnalyzed: ${inlineFileNames.join(', ')}` : ''}
${skipped.length > 0 ? `- filesNotIntrospectable: ${skipped.join(', ')}` : ''}

Requirements:
- Start the response with json that indicates the score in the format: {"percentCorrect": XX}
- Score 0–100 based on how well the submission satisfies the grading criteria
- Address the student directly
- Acknowledge what the submission does well
- Note any gaps or issues clearly but constructively
- Reference the specific file(s) you are commenting on by name when relevant
- Keep the tone encouraging
- Limit feedback to 200 words
${context ? `${interactionContextRequirements(context)}\n` : ''}`;

  const parts = [{ text: promptText }, ...inlineParts];
  const responseText = await makeAiRequest(null, [{ role: 'user', parts }], user);

  let feedbackData = { percentCorrect: undefined };
  let feedback = responseText;
  const jsonMatch = feedback.match(/^\s*(?:`+json\s*)?(\{[\s\S]*?\})(?:\s*`+)?/);
  if (jsonMatch) {
    try {
      feedbackData = JSON.parse(jsonMatch[1]);
      feedback = feedback.slice(jsonMatch.index + jsonMatch[0].length).trim();
    } catch (error) {
      console.error('Failed to parse AI feedback JSON:', error);
    }
  }
  return { feedback, percentCorrect: feedbackData.percentCorrect };
}

function extractFirstHttpUrl(text) {
  const match = String(text || '').match(/https?:\/\/[^\s)\]"'<>]+/i);
  return match ? match[0] : '';
}

/**
 * Generates feedback using explicit grading criteria against fetched target content.
 *
 * @async
 * @param {Object} data - Learner submission context and metadata.
 * @param {string} gradingCriteria - Criteria used to score the submission.
 * @param {string} urlPrompt - Prompt used by AI to generate the target URL.
 * @param {Object} user - Current learner/user context.
 * @returns {Promise<{ feedback: string, percentCorrect: number, targetUrl: string, fetchStatus?: number }>} Grading feedback and score.
 */
export async function aiUrlFeedbackGenerator(data, gradingCriteria, urlPrompt, user, context = null) {
  const sourceUrl = String(data?.learnerUrl || '').trim();
  if (!sourceUrl) {
    throw new Error('A learner URL is required for criteria-target grading.');
  }

  let targetUrl = sourceUrl;
  const normalizedUrlPrompt = String(urlPrompt || '').trim();
  if (normalizedUrlPrompt) {
    const urlGenerationPrompt = `You are a URL targeting assistant.
Transform the user-provided URL into exactly one target URL to fetch.

User provided URL:
${sourceUrl}

Transformation instruction:
${normalizedUrlPrompt}

Example:
- User provided URL: https://raw.githubusercontent.com/byucsstudent/startup
- Instruction: Convert the user provided URL to create a URL that is the path to the raw GitHub content for the README.md file.
- Output URL: https://raw.githubusercontent.com/byucsstudent/startup/main/README.md

Requirements:
- Return exactly one absolute http or https URL
- The output must be based on the user provided URL and instruction
- Prefer deterministic URL transformation (do not invent unrelated URLs)
- For GitHub repository links, convert to the correct raw content URL when requested
- Do not return markdown, quotes, labels, or commentary
- Output must be only the URL`;

    const generatedUrlText = await makeSimpleAiRequest(urlGenerationPrompt, user);
    targetUrl = extractFirstHttpUrl(generatedUrlText);
    if (!targetUrl) {
      throw new Error('Unable to generate a valid target URL from prompt.');
    }
  }

  const fetched = await service.makeUrlValidationRequest({
    url: targetUrl,
    includeContent: true,
    maxChars: URL_CONTENT_MAX_CHARS,
    timeoutMs: 10000,
  });

  if (!fetched?.ok) {
    const fetchReason = fetched?.error || 'Unable to fetch target URL.';
    return {
      feedback: `Unable to evaluate against the target URL: ${fetchReason}`,
      percentCorrect: 0,
      targetUrl,
      fetchStatus: fetched?.status,
    };
  }

  const excerpt = fetched?.contentExcerpt || '';
  const truncated = urlExcerptWasTruncated(fetched, URL_CONTENT_MAX_CHARS);
  const totalChars = Number(fetched?.contentChars) || 0;
  const partialNotice = truncated
    ? partialSubmissionNotice({
        what: 'target page',
        reviewed: totalChars > excerpt.length ? `the first ${excerpt.length.toLocaleString('en-US')} of ${totalChars.toLocaleString('en-US')} characters of its text` : `the first ${excerpt.length.toLocaleString('en-US')} characters of its text`,
        omitted: totalChars > excerpt.length ? `the remaining ${(totalChars - excerpt.length).toLocaleString('en-US')} characters` : 'the rest of the page',
        tellLearner: false,
      })
    : '';

  const prompt = `You are an expert educational reviewer.
Evaluate the learner submission using the grading criteria and the fetched target reference.
${context ? `\n${formatInteractionContext(context)}\n` : ''}
${Object.entries(data || {})
  .filter(([, v]) => v !== undefined && v !== null && v !== '')
  .map(([key, value]) => `- ${key}: ${value}`)
  .join('\n')}

Grading Criteria:
${gradingCriteria}

Target URL:
${targetUrl}

Fetched Target Title:
${fetched?.title || 'N/A'}

Fetched Target Content${truncated ? ' (partial — see notice below)' : ''}:
[START OF TARGET CONTENT]
${excerpt}
[END OF TARGET CONTENT]
${partialNotice ? `\n${partialNotice}\n` : ''}
Requirements:
- Start the response with json in the format: {"percentCorrect": XX}
- Score 0-100 based on alignment with grading criteria and target reference
- If grading criteria references checklist completion, count checked items, evaluate quality of described work for each checked item, and weight score by both completion and quality
- If expected sections are missing${truncated ? ' from the content you were given and could not be in the part that was not provided' : ''}, explain what is missing and reduce score accordingly
- Address the student directly
- Acknowledge strengths
- Identify improvement areas clearly and constructively
- Keep feedback supportive
- Limit feedback to 180 words or less${context ? `\n${interactionContextRequirements(context)}` : ''}`;

  let feedbackData = { percentCorrect: undefined };
  let feedback = await makeSimpleAiRequest(prompt, user);
  const jsonMatch = feedback.match(/^\s*(?:`+json\s*)?(\{[\s\S]*?\})(?:\s*`+)?/);
  if (jsonMatch) {
    try {
      feedbackData = JSON.parse(jsonMatch[1]);
      feedback = feedback.slice(jsonMatch.index + jsonMatch[0].length).trim();
    } catch (error) {
      console.error('Failed to parse AI feedback JSON:', error);
    }
  }

  const partialReview = truncated ? { reviewedChars: excerpt.length, totalChars: totalChars > excerpt.length ? totalChars : null } : null;
  return {
    feedback: partialReview ? `${String(feedback || '').trim()}\n\n${partialReviewNote(partialReview)}` : feedback,
    percentCorrect: feedbackData.percentCorrect ?? 100,
    targetUrl,
    fetchStatus: fetched?.status,
    ...(partialReview ? { partialReview } : {}),
  };
}

export async function aiLearnerFeedbackGenerator(senderName, learnerData, courseData) {
  const prompt = buildLearnerFeedbackPrompt(senderName, learnerData, courseData);

  const response = await makeSimpleAiRequest(prompt);
  const text = String(response || '')
    .trim()
    .replace(/,(\s*[}\]])/g, '$1');
  try {
    return JSON.parse(text);
  } catch {
    const match = text.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        return JSON.parse(match[0]);
      } catch {}
    }
    return { subject: `Checking in on your progress`, body: response };
  }
}

export async function aiPulseGenerator(data) {
  return makeSimpleAiRequest(buildPulsePrompt(data));
}

/**
 * Sends a prompt to the Gemini generative language model and returns the generated content.
 *
 * @async
 * @function makeSimpleAiRequest
 * @param {string} prompt - The prompt text to send to the AI model.
 * @returns {Promise<string>} The generated content from the AI model.
 */
export async function makeSimpleAiRequest(prompt, user) {
  const contents = [
    {
      parts: [
        {
          text: prompt,
        },
      ],
    },
  ];
  return makeAiRequest(null, contents, user);
}

/**
 * Sends a prompt to the Gemini generative language model and returns the generated content.
 *
 * @async
 * @function makeAiRequest
 * @param {string|null} instructions - The system instructions to send to the AI model.
 * @param {Array} contents - The contents to send to the AI model.
 * @returns {Promise<string>} The generated content from the AI model.
 */
async function makeAiRequest(instructions, contents, user) {
  const body = {
    ...standardRequestBody,
    ...(instructions && { system_instruction: instructions }),
    contents,
  };

  const responseText = await service.makeGeminiApiRequest(body);
  let cleanedText = responseText.replace(/^```.+\s*([\s\S]*?)\s*```$/i, '$1').trim();
  if (user && user.name) {
    cleanedText = cleanedText.replace(/\[Student('s)? Name\]/i, user.name);
  }

  return cleanedText;
}

const standardRequestBody = {
  safetySettings: [
    {
      category: 'HARM_CATEGORY_HARASSMENT',
      threshold: 'BLOCK_MEDIUM_AND_ABOVE',
    },
    {
      category: 'HARM_CATEGORY_HATE_SPEECH',
      threshold: 'BLOCK_MEDIUM_AND_ABOVE',
    },
    {
      category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT',
      threshold: 'BLOCK_MEDIUM_AND_ABOVE',
    },
    {
      category: 'HARM_CATEGORY_DANGEROUS_CONTENT',
      threshold: 'BLOCK_MEDIUM_AND_ABOVE',
    },
  ],
};

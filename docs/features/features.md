# Features

<img src="../../public/masteryls-logo-horizontal.png" width="300" />

MasteryLS combines GitHub-based course authoring, interactive learning, progress tracking, and optional Canvas and AI services.

## Learn on the web or install the app

MasteryLS works in modern desktop and mobile browsers. It can also be installed as a progressive web app (PWA) from a supported browser. From an enrolled course card, select the download icon beside the schedule icon and confirm to save its published text topics, resolved course schedule, and referenced images on this device. A check icon indicates a saved course; select it to remove the download. The download may take a few minutes and use bandwidth. It can continue while navigating within MasteryLS, but closing or reloading the app interrupts it. While offline, the dashboard keeps its course-card layout and shows only courses saved on this device. Downloads are tied to the signed-in account on this device and remain until removed; signing out does not erase them.

Offline mode is for reading. An **Offline** chip in the app bar indicates connection status and explains what needs a connection in its tooltip. Topics with the **instruction** and **project** types are readable offline; other topic types show that their content is unavailable. Interactions embedded in these topics show their title and an offline-unavailable message without revealing the activity. Submissions, progress updates, attendance, editing, AI tools, and other server-backed actions require a connection. A course download does not include video or embedded media. Reconnect before expecting new content or account changes to appear.

The **About** page shows the deployed version and includes **Check for updates**. When a newer version is available, the app applies the service-worker update and reloads.

| `Install` | `Open` | `Learn` |
| :---: | :---: | :---: |
| <img src="mobileInstall.png" width="300" /> | <img src="mobileHome.png" width="300" /> | <img src="mobile.png" width="300" /> |

## Browse courses and track progress

Public course content may be viewable without signing in. Learners sign in to enroll, submit work, save notes, and keep progress associated with their account. Progress always belongs to an enrollment. A learner in a sectioned course sees their term and section (for example, *Winter 2027 · Section 1 online*) at the left end of the classroom toolbar and on their dashboard course card; a staff member observing a learner sees that learner's section. A signed-in user who opens a course they aren't enrolled in (for example, from a shared link) sees it read-only: interactions are disabled, exams and assessments show an enroll notice, and nothing is recorded until they enroll from the dashboard. If MasteryLS can't confirm a learner's enrollment (it retries once), the course shows a full-page *currently unavailable* message with **Try again** rather than opening read-only. Available sign-in methods depend on the installation; MasteryLS supports email-based one-time-password authentication.

The dashboard shows enrolled courses and progress. When a course has several open sections, a learner chooses a section during enrollment. Course staff (root, editors, mentors) always join without a section, so they are never placed into a learner roster; they choose which schedule to view from the schedule picker. Attendance and pulses are for learners only: staff are left out of attendance counts and course/section pulses, and aren't asked to take their own pulse. The section connects the learner to the right schedule and, where enabled, attendance.

![Dashboard](dashboard.png)

MasteryView summarizes course mastery and lets staff review a course roster for one term at a time (the current term by default), filter by section, and inspect individual learners. The selected term also scopes the **Metrics** and **Pulses** tabs. Its **Metrics** tab charts course engagement (topic views) over a selectable time range, and the Progress view provides a detailed activity history.

![Mastery view](masteryView.png)

![Progress](progress.jpg)

## Course content and interactions

Course structure and Markdown content are stored in GitHub. Topics can include prose, images, video, audio, code, embedded content, and interactive activities. Learners use a topic list and search; level-two headings from the current topic also appear as jump links in the table of contents. If GitHub briefly fails to deliver course content, MasteryLS retries automatically; if it keeps failing, the course or topic shows a *couldn't be loaded* message that says GitHub is the part that isn't responding (with its error, such as 503, and a link to GitHub's status page) and offers **Try again**.

Course authors can use these topic types:

- **Instruction:** Markdown lesson content with embedded interactions.
- **Exam:** a mastery assessment built from the course's interaction and submission workflows.
- **Project:** a deliverable or submission topic that may be reviewed by an instructor.
- **Video** and **Embedded:** media or external content topics.
- **Disciplinary Reasoning Assessment (DRA):** a scenario-based assessment with practice and/or final modes.
- **Interview:** an AI-simulated interview assessment with practice and/or final modes. The difficulty sets how friendly the interviewers are, how hard the questions are, and how much evidence each level needs. The evaluation scores two areas — **Competency** (role knowledge, problem solving, communication, relevant experience; 60%) and **Disposition** (curiosity, collaboration, demeanor; 40%) — where each piece of evidence adds or removes the points shown on it and moves a component from Beginning toward Exemplary. It opens with an encouraging summary and a **How to improve** list of tips for the weakest components (each grounded in a moment from the interview), and flags any **concerns** (such as asking to end the interview, rudeness, or ethical issues) without changing the score. The Canvas comment shows the same single score as the grade. Authors can add optional **final instructions** (Markdown) to an interview topic; when present, a learner starting the final sees them in a dialog and must check **"I have read and understand these instructions"** before the final begins. A final can be started only once, and only one interview (practice or final) can be in progress at a time — there is no Cancel, so a learner finishes the current run with **Complete assessment** before starting another; until it is finished, returning to the topic always reopens it (it is never hidden behind an earlier practice run), and completing a run mid-session still evaluates that session's conversation. In the interview chat, Enter starts a new line; answers are sent with the **Send** button or Ctrl/Cmd+Enter, so a stray keypress can't send a half-written answer. A **final** (Interview or DRA) is scored against the whole assessment: completing it early scales an interview's score by the sessions completed (sessions skipped because the interviewer ended the interview count as unfinished), or counts each DRA stage that isn't written up as 0 in the Process score. The learner is warned in the completion dialog, and the Evaluation, the instructor review, and the Canvas feedback show an **Ended early** notice and the reduced score. Practice runs are not penalized. Once a run is completed, its **Evaluation Snapshot** shows when it was completed and the **total time** from starting the run to completing it (breaks included) — visible to the learner and to instructors. On an interview topic, instructors (root, editors, and mentors) see an **All evaluations** tab that pages through every learner's completed final interview evaluation, with an **Observe** button to drop into an interesting learner and review their full interview run. This interview review and the per-interaction **Show learner responses** panel share the same filter bar: **Term** (defaulting to the current term; hidden when the course has no terms), **Learner** (type part of a name or email to keep only matching learners), an **Observe** button for the learner shown, and previous/next arrows with a count (0 of 0 when nothing matches). Multiple-choice interactions show a first-attempt summary until a learner filter is typed. The responses reload each time the panel is opened. For both the Interview and DRA chat assessments, MasteryLS quietly records how many times a learner **pasted** content into a chat prompt and how many words were pasted — the learner sees no indication of this, but an instructor **observing** that learner sees pasted messages highlighted with the pasted word count (e.g. "Pasted · 40 of 52 words"), and the interview **All evaluations** tab shows each learner's paste count and pasted words out of all the words they sent (e.g. "2 pastes · 120 of 400 words"); on an Interview's **Evaluation** tab, instructors also see that paste summary for any run they open — practice or final, their own or a learner's while observing — an integrity signal for answers that may have been copied in wholesale.
- **Schedule:** a course calendar rendered from schedule Markdown. Clicking a session row highlights it and the topics it links to in green in the topic list. Clicking the row again clears the highlight.

Embedded interactions include multiple choice, multiple select, essay, survey, Likert, file submission, URL submission, GitHub submission, GitHub questions (questions about the learner's own repository, with their answers graded), teaching, prompt, web page, and AI web page. Their scoring and feedback depend on their type and authoring settings; not every interaction is AI-graded. See the [Editor Tutorial](../editorTutorial/editorTutorial.md) and [interaction examples](../example-topic/example-topic.md) for details.

## Terms, schedules, sections, and attendance

Editors organize instruction into terms and sections. Schedules hold the delivery calendar and can be shared by sections. An enrollment's section determines which schedule a learner sees. Editors manage these records in the classroom's **Terms & Sections** view; learners do not see that management view.

Attendance is optional per section. Instructors enable it in Terms & Sections, open a session for a section, and share the session code. Learners in enabled sections can check in and review their attendance history. Instructor views include session response summaries and charts.

## AI support

Depending on course settings and the interaction type, Gemini-powered features can help editors generate or revise course material, help learners discuss a topic, and provide feedback on submissions. Instructors can review learner work and may override or supplement AI feedback. AI requests include the relevant course context — the course description, the course's **audience level** (set in course Settings, default "University student"), and the topic content around the activity — and grading of a resubmission also sees the learner's previous score and feedback, so feedback can note what improved. AI features require a configured backend key and should be treated as assistance, with course staff responsible for the instructional decisions.

![Discussion](discuss.jpg)

## GitHub authoring and history

Editors can create and revise Markdown-based course material in MasteryLS. Changes are committed to the connected GitHub repository, where the normal Git history, diffs, and collaboration tools remain available. Course and topic publication states control what learners can see.

![GitHub content](github.jpg)

![Commit history](commits.jpg)

## Canvas integration

An editor can link a MasteryLS course to Canvas to export course content and connect selected topics to Canvas pages, quizzes, or assignments. Depending on course configuration, MasteryLS can also send grades or feedback to Canvas. Some assessment types, such as DRA and Interview, send a suggested score and feedback rather than an automatic authoritative grade.

Staff can open a Canvas-linked learner's Canvas grades from the learner's MasteryView detail when the learner can be matched to a Canvas account.

![Canvas integration](canvas.jpg)

![Course export](export.jpg)

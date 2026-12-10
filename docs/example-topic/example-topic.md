# Instruction Title

This is the content of the instruction. It can include **bold text**, _italic text_, <sub>sub</sub>, <sup>super</sup>, and even [links](https://example.com).

## Quiz

Quizzes in Mastery LS format

### Multiple choice

```masteryls
{"id":"39280", "title":"Multiple choice", "type":"multiple-choice" }
Simple **multiple choice** question

- [ ] This is **not** the right answer
- [x] This is _the_ right answer
- [ ] This one has a [link](https://cow.com)
- [ ] This one has an image ![Stock Photo](https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=400&q=80)
```

### Multiple select

```masteryls
{"id":"39281", "title":"Multiple select", "type":"multiple-select" }
A **multiple select** question can have multiple answers. Incorrect selections count against correct ones when calculating the correct percentage.

- [ ] This is **not** the right answer
- [x] This is _the_ right answer
- [ ] This is **not** the right answer
- [x] Another right answer
- [ ] This is **not** the right answer
```

### Essay

```masteryls
{"id":"39282", "title":"Essay", "type":"essay" }
Simple **essay** question
```

### Survey

```masteryls
{"id":"40824056-92f3-48e6-8f68-f0f63d67071f", "title":"Multiple select survey", "type":"survey",  "multipleSelect": "true" }
What would you have as a pet?

- [ ] 🐱 Cat
- [ ] 🐶 Dog
- [ ] 🐹 Hamster
- [ ] 🐠 Fish
- [ ] 🪨 Rock
- [ ] Other
```

```masteryls
{"id":"bd56d044-03ce-45f2-b004-462c911ce27d",   "title":"Multiple choice survey", "type":"survey" }
I found this instruction helpful?

- [ ] 🙂 Helpful
- [ ] 😐 **Somewhat** helpful
- [ ] 🙁 **Not** helpful
```

### Likert

```masteryls
{"id":"9f6b1470-6384-45f8-a13a-045b9278f6a2", "title":"Lesson Reflection", "type":"likert", "showResults":"always"}
Rate each statement on the same scale.

Scale: Strongly disagree | Disagree | Neutral | Agree | Strongly agree

| qid | item |
|-----|------|
| prep | I came prepared for class. |
| engage | I stayed engaged throughout the lesson. |
| confidence | I feel confident using the new skill. |
```

```masteryls
{"id":"ef1f9d20-99b5-4adc-ab98-3a6536234103", "title":"Team Pulse (Editor Results)", "type":"likert", "showResults":"editor", "required":"false"}
Rate each statement.

Scale: Never | Rarely | Sometimes | Often | Always

| id | statement |
|----|-----------|
| communication | My team communicated effectively this week. |
| support | I felt supported when I got stuck. |
| ownership | I took ownership of my assigned tasks. |
```

#### likert authoring notes

- `type`: Must be `likert`.
- `showResults`: Optional. `always` shows summaries to everyone, `editor` restricts summary visibility to editors/root users.
- `required`: Optional. Defaults to `true`; set to `false` to allow partial responses.
- Scale: Use one inline line like `Scale: Strongly disagree | Disagree | Neutral | Agree | Strongly agree` (positions are inferred by ordering).
- Questions: Use a markdown table with two columns (`qid`/`id` and `item`/`statement`/`question`).
- Summary: Includes per-question distributions and averages, plus overall average/respondent count.

### File submission

```masteryls
{"id":"39283", "title":"File submission", "type":"file-submission", "syncGrade":false, "autoGrade":false }
Simple **submission** by file
```

#### file-submission authoring notes

- `syncGrade`: Optional boolean (`false` by default). When `true`, shows **Submit to Gradebook** after grading feedback is available.
- `autoGrade`: Optional boolean (`false` by default). When `true`, Gradebook receives both a comment and a posted grade; when `false`, Gradebook receives a submission comment only.

### URL submission

```masteryls
{"id":"39284", "title":"URL submission", "type":"url-submission", "validateUrl":true, "syncGrade":false, "autoGrade":false }
Simple **submission** by url
```

```masteryls
{"id":"39287", "title":"URL submission (AI criteria + URL transform)", "type":"url-submission", "validateUrl":true, "syncGrade":false, "autoGrade":false, "gradingCriteria":"- Include a section named HTML Deliverable\n- At least two completed checklist items are explained clearly", "urlPrompt":"Convert the user provided URL to create a URL that is the path to the raw GitHub content for the README.md file." }
Submit your repository URL.
```

```masteryls
{"id":"39288", "title":"URL submission (AI criteria only)", "type":"url-submission", "syncGrade":false, "autoGrade":true, "gradingCriteria":"- Include a section named HTML Deliverable\n- At least two completed checklist items are explained clearly" }
Submit a direct URL to the page or document you want graded.
```

#### url-submission authoring notes

- `type`: Must be `url-submission`.
- `validateUrl`: Optional boolean (`false` by default). When `true`, URL format/accessibility is validated on submit.
- `urlPrompt`: Optional prompt used to transform the learner's submitted URL into a target URL before evaluation.
- `gradingCriteria`: Optional text rubric for AI scoring. If no `gradingCriteria`: URL submissions receive standard submission handling (full credit behavior if URL is valid).
  - The AI reviews up to the first 100,000 characters of the target page's text. Raw text/Markdown (such as a raw GitHub README) is used as-is, and HTML is converted to text that keeps headings, lists and checklist state (`[x]`/`[ ]`) while leaving out navigation, footers and scripts. A longer page is reviewed only in part. The feedback ends with a note saying how much was reviewed, and items that might be in the unreviewed part aren't marked as missing.
- `syncGrade`: Optional boolean (`false` by default). When `true`, the ability to sync the grade to a linked gradebook is enabled and the **Submit to Gradebook** button is displayed. The grade is not synced until the user presses the button. Gradebook submission always includes a comment with generated feedback and suggested grade. If the course is not linked then the submission button is not displayed.
- `autoGrade`: Optional boolean (`false` by default). If `syncGrade` is true then `autoGrade` controls how the grade is submitted to the linked gradebook.
  - `true`: Submit URL + comment + posted grade.
  - `false`: Submit URL + comment only (TA/instructor can review before posting grade).

### Teaching

```masteryls
{"id":"b1de730b-9331-4e2f-8c7b-b8ff66a51a03", "title":"Teaching", "type":"teaching" }
Help me understand the **Socratic method**.
```

### Web Page

```masteryls
{"id":"39289", "title":"Web Page (Inline HTML)", "type":"web-page", "height":320}
<body style="margin:0;display:grid;place-items:center;min-height:100vh;background:#0f172a;color:#e2e8f0;font-family:ui-monospace,monospace;">
  <h1>Inline web page preview</h1>
</body>
```

```masteryls
{"id":"39290", "title":"Web Page (From File)", "type":"web-page", "file":"instruction/topic1/starter-page.html", "height":"40vh"}
This body text is optional when using `file`.
```

#### web-page authoring notes

- `type`: Must be `web-page`.
- `id`: Optional but recommended unique interaction id.
- `title`: Optional display title.
- `file`: Optional path to an HTML file resolved from the topic path.
  - The resolved URL must be HTTPS to load.
- `height`: Optional initial frame height.
  - Accepted values: number (treated as pixels), numeric string (pixels), or CSS unit values ending in `px`, `rem`, `em`, `vh`, `vw`, or `%`.
  - Invalid or missing values default to `240px`.
- Body HTML: Optional inline HTML in the interaction body.
  - If both inline HTML and `file` are provided, inline HTML is used.
- Runtime behavior:
  - The frame is resizable by drag or keyboard arrows.
  - Minimum frame height is `50px`.

### AI Web Page

```masteryls
{"id":"39285", "title":"AI Web Page (Prompt + Starter HTML)", "type":"ai-web-page", "height":420, "gradingCriteria":"Create a responsive page with semantic HTML, accessible labels, and a clear call-to-action. Score based on structure, accessibility, and prompt alignment."}
Build a landing page for a student coding club.
Use the prompt box to generate a first version, then edit and submit.

~~~html
<!doctype html>
<html>
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Coding Club</title>
    <style>
      body { font-family: sans-serif; margin: 0; padding: 24px; }
      main { max-width: 720px; margin: 0 auto; }
      .cta { display: inline-block; padding: 10px 14px; background: #0b60d0; color: #fff; text-decoration: none; border-radius: 8px; }
    </style>
  </head>
  <body>
    <main>
      <h1>Join Coding Club</h1>
      <p>Build projects, prepare for hackathons, and level up your skills.</p>
      <a class="cta" href="#join">Join now</a>
    </main>
  </body>
</html>
~~~
```

```masteryls
{"id":"39286", "title":"AI Web Page (Manual Only)", "type":"ai-web-page", "allowAiPrompt":false, "file":"instruction/topic1/starter-page.html"}
Revise the starter HTML manually, then submit.
This interaction hides AI prompt generation and starts from the configured file.
```

#### ai-web-page authoring notes

- `title`: Displayed above the interaction.
- Directions: Use regular markdown body text (outside code fences).
- Starter HTML from body: Provide an optional `html` code fence in the interaction body (prefer `~~~html` inside a `masteryls` fence).
- Starter HTML from file: Provide optional `file` metadata with a path resolvable from the topic.
- `allowAiPrompt`: Optional boolean (`true` by default). If `false`, prompt generation UI is hidden.
- `gradingCriteria`: Optional text criteria used for AI grading on submit.
  - If omitted, submission receives full credit (100%).
- Submission history: Learners can load a previous submission, edit it, and submit again as a new record.

## Lists

- Item 1
- Item 2

* Item 1
* Item 2

- nested
  1. cow
  1. rat
  1. dog
- more
  1. apple
  1. pie

## Color circles

`#0969DA`

## Section links

[Link to mentions](#mentions)

## Code Block

```javascript
function example() {
  console.log('This is a code block');
}
```

## Mermaid Diagram

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "lineColor": "#9ca3af", "primaryBorderColor": "#9ca3af", "secondaryBorderColor": "#9ca3af", "tertiaryBorderColor": "#9ca3af", "clusterBorder": "#9ca3af", "edgeLabelBackground": "#ffffff", "primaryTextColor": "#111827"}}}%%
graph TD;
  A[Start] --> B{Is it working?};
  B -- Yes --> C[Great!];
```

## Blockquote and Important Note

> This is a blockquote.

> [!IMPORTANT]
>
> This is an important note that should be highlighted.

## Tables

| Syntax    | Description |
| --------- | ----------- |
| Header    | Title       |
| Paragraph | Text        |

## Task Lists

- [x] Feature 1
- [ ] Feature 2
- [ ] Feature 3

## Strikethrough

~~This was mistaken text~~

## Emoji

:smile: :rocket: :tada: :+1:

## Images

![Stock Photo](https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=800&q=80)

## Mentions

@leesjensen - you are needed

## Issue/PR References

#1 - relative

leesjensen/masteryls#1 - absolute

softwareconstruction240/softwareconstruction#297 - absolute

## Autolinked URLs

https://github.com

## Inline HTML

<span style="color: red;">This is red text</span>
cow</br>rat

## Footnotes

Here is a footnote reference.[^1]

[^1]: This is the footnote.

## Collapsed summary

<details>
<summary>My top languages</summary>

| Rank | Languages  |
| ---: | ---------- |
|    1 | JavaScript |
|    2 | Python     |
|    3 | SQL        |

</details>

## Horizontal lines

---

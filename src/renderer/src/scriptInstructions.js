// instructions.md for an outside AI writer: the exact screenplay format Techlit Studio's
// parser accepts (src/service/screenplay.js) and its shot planner expects, so an agent
// handed this file writes a script that imports and plans cleanly. Downloaded from the
// Projects wizard's story step ("Download instructions.md").

export function downloadScriptInstructions() {
  const blob = new Blob([SCRIPT_INSTRUCTIONS_MD], { type: 'text/markdown' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'script-instructions.md'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

export const SCRIPT_INSTRUCTIONS_MD = `# Writing a script for Techlit Studio

You are writing a screenplay for **Techlit Studio**, an AI film studio. The studio reads
this file, splits it into scenes and shots, generates storyboard panels, and films every
shot with an AI video model. Follow the format below exactly — the parser is strict about
a few things, and the shot planner can only film what the script actually says.

## Output

- Deliver the script as **plain text** (save it as \`.txt\`, \`.md\` or \`.fountain\`).
- No markdown headings, no comments, no notes-to-self in the file — only the screenplay.
- If the studio asks for a title page line, use \`Title: <name>\` as the very first line.

## The three building blocks

Blocks are separated by **blank lines**. A block is either a scene heading, dialogue, or
action — decided by how it starts.

### 1. Scene headings — start a block with \`INT.\` or \`EXT.\`

\`\`\`
INT. LIVING ROOM - EVENING
EXT. BEACH - DAY
INT./EXT. MOVING CAR - NIGHT
\`\`\`

- \`INT.\` = inside, \`EXT.\` = outside. The middle part becomes the **location** (keep it
  short and consistent — "LIVING ROOM", not "living rm"). Whatever follows \` - \` is the
  time of day — use \`DAY\` or \`NIGHT\` (planner and sketches use it).
- One heading per scene, in story order. Never write "SCENE 1" as a heading — an all-caps
  line with no INT/EXT is read as a character's name, not a scene.
- The studio ignores standalone transition lines (\`CUT TO:\`, \`FADE OUT.\`,
  \`FADE TO BLACK.\`, \`THE END.\`) — you may leave them out.

### 2. Dialogue — a name in CAPS, then the words on the following lines

\`\`\`
MAYA
Eighteen. Make it a good one.

DAD
(proud, warm)
You got it, kiddo.
\`\`\`

- The name line: **all caps, at most 40 characters, no ending punctuation**.
  Extensions like \`(V.O.)\`, \`(O.S.)\`, \`(CONT'D)\` after the name are understood.
- One block = one speaker. Everything until the blank line is theirs: spoken words, plus
  optional \`(parentheticals)\` on their own lines for delivery.
- **Keep spoken lines short**: the studio fits each line into one 3–10 second shot at
  about 1 second per 2.5 words plus 1 second. A 15-word line is fine; a 60-word speech
  should be split across several dialogue blocks (or several scenes).
- The planner puts every spoken line in exactly one shot, word for word. Dialogue NOT
  under a caps name is treated as action and loses its speaker.

### 3. Action — every other block

\`\`\`
Maya stands over a white cake with eighteen lit candles at the table in the string-lit
living room, wrapping paper scattered on the floor.
\`\`\`

- Present tense, concrete, filmable: what we see and hear, in order. The planner turns
  action into shots (one shot never cuts — "she runs and then cuts to a wide" is two
  beats, so write them as two sentences).
- Don't summarize ("they talk about the plan") — write the visible moment.
- Don't write what must NOT appear; the model films every noun you give it.

## What the studio does with it (so write for the planner)

- Scenes are split at headings; each scene is planned into 3–10 s shots with an
  establishing opening shot, staging by screen side, and a camera per shot.
- Speakers matching an existing character are cast automatically; locations are created
  from your headings. Use **consistent names** — "MAYA" in dialogue and "Maya" in action
  must be the same person.
- The planner will not invent people, props, lines, or camera moves the script doesn't
  have. If a moment matters, write it.
- Length guide: a rough page of this format per minute or two of film. Very short scripts
  (one tiny scene) give the planner almost nothing to film.

## Template

\`\`\`
Title: <film name>

INT. <PLACE> - <DAY or NIGHT>

<what we see, one or two sentences of action>

<NAME IN CAPS>
<what they say.>

<more action>

EXT. <ANOTHER PLACE> - <TIME>

<action>

<NAME>
(line)
\`\`\`

## Example

\`\`\`
Title: Eighteen

INT. LIVING ROOM - EVENING

Maya stands over a white cake with eighteen lit candles at the table in the string-lit
living room, wrapping paper scattered on the floor. Dad leans in beside her and touches
a match to the last candle, then straightens up beside the cake.

MAYA
Eighteen. Make it a good one.

DAD
(proud, warm)
You got it, kiddo.

Maya closes her eyes, leans in over the cake, and blows. Every candle goes out in one
breath. Dad laughs and flicks the light switch. The room goes dark except for the window.

DAD
Gift time.

He pulls a small wrapped box from behind his back and sets it on the table.

MAYA
You didn't.

DAD
Complete the set. Open it.

Maya tears the paper. Car keys. She stares at him, then at the cake, and grins.
\`\`\`

## Checklist before you hand the script back

- [ ] Every scene starts with \`INT.\` or \`EXT.\` + location + \` - \` + time of day.
- [ ] Every spoken line is under an all-caps name (≤ 40 chars, no ending punctuation),
      and one block has exactly one speaker.
- [ ] Dialogue lines are short enough to say in a few seconds.
- [ ] Character names are consistent between dialogue and action.
- [ ] Action is present tense and filmable — no summaries, no "we see" commentary.
- [ ] Blocks are separated by blank lines (a name glued to the paragraph above it is not
      read as dialogue).
- [ ] The file is plain text with no markdown decoration.
`

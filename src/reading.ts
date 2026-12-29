import { sources, byCard } from "./evidence.ts";
import { api } from "./account.ts";
import { esc } from "./challenges.ts";
export const books = [
  [
    "after-the-answer",
    "After the Answer",
    "Six short stories about checking a suggestion when one detail changes.",
    "6 stories",
    "/detective.webp",
  ],
  [
    "one-try-before-ai",
    "One Try Before AI",
    "A workbook for making your own attempt before asking for help.",
    "14 days",
    "/reader.webp",
  ],
] as const;
const extra = [
  [
    "What stays after help ends?",
    "Wu et al. · 2026 · Preprint",
    "https://arxiv.org/abs/2608.23543",
    "In a logic-puzzle experiment, cheaper help increased requests. More independent effort was associated with greater estimated gains. The study does not establish what WitLap will do for you.",
  ],
  [
    "A broken streak",
    "Silverman & Barasch · 2023",
    "https://doi.org/10.1093/jcr/ucac029",
    "Across seven studies, highlighting a broken streak could discourage the next action compared with highlighting an intact one. Our seven-day view is a design choice.",
  ],
  [
    "Adaptive practice",
    "Klinkenberg et al. · 2011",
    "https://doi.org/10.1016/j.compedu.2011.02.003",
    "Maths Garden estimated difficulty as children solved arithmetic tasks. Our three levels use simpler rules and have not been calibrated on learners.",
  ],
  [
    "A cue for practice",
    "Lally et al. · 2010",
    "https://doi.org/10.1002/ejsp.674",
    "Participants repeated a behaviour in a familiar context. The time taken for automaticity to develop varied widely. We offer optional cues without promising a timeline.",
  ],
  [
    "Motivation and choice",
    "Ryan & Deci · 2020",
    "https://doi.org/10.1016/j.cedpsych.2020.101860",
    "This review discusses autonomy, competence and relatedness in education. Our difficulty controls offer choice. Their effects on engagement need testing.",
  ],
] as const;
const refs = [...sources, ...extra];
function citation(n: number) {
  const [title, credit, url, body] = refs[n - 1];
  return `<details class="paper" id="source-${n}"><summary><span class="n">${String(n).padStart(2, "0")}</span><span>${title}<small>${credit}</small></span></summary><p>${body}</p><a href="${url}" target="_blank" rel="noopener noreferrer">Open original source ↗</a></details>`;
}
const noteList = [
  [
    "Why we let you go first",
    "Two players finish on four out of five. One kept every answer. The other corrected a mistake and abandoned a correct answer. The total cannot tell these stories apart.",
    "We record the first choice, the suggestion and the final choice separately. We count harmful adoption only if a correct starter switches to Pip’s specific wrong answer. Corrections count when an incorrect starter gets the right advice and finishes correctly.",
    "Our design uses scripted advice. Five tasks cannot say how someone uses AI in everyday life.",
    [1, 2, 15],
  ],
  [
    "What stays when AI leaves?",
    "Could someone use the same idea after the example changes? Trying a new problem is a better test of that particular question than recognising a familiar answer.",
    "Our three-day check asks for another attempt before showing the solution. Self-review stays separate from the daily score. For a future test we would compare previously unseen, equivalent tasks with and without earlier assistance.",
    "This is a research proposal. We have no human outcome data for WitLap. The three-day gap is a starting point.",
    [3, 4, 12, 15],
  ],
  [
    "How we choose puzzle three",
    "We ran every combination of 14 sets and three difficulty levels through the scoring and restore code. All 42 produced the expected answer for puzzle three and kept the same score after reload.",
    "For this release the skill rotates with the daily set. After your first completed lap, the next new lap chooses a level for puzzle three. Two successive misses at that level move it down. Three correct out of four, including the latest, move it up. You can set your own level before starting. Manual choices do not train this rule.",
    "These are software checks with synthetic players. The rule uses three skill groups and up to 30 recent laps. Whether players enjoy the resulting pace still needs a playtest.",
    [17, 19],
  ],
] as const;
export function basis(i: number) {
  return `<p>The worked solution follows from the question. These sources explain why we designed this kind of task. They did not supply or validate its answer.</p>${byCard[i].map(citation).join("")}`;
}
export function article(i: number) {
  const [, lead, body, limit, ids] = noteList[i];
  return `<div class="essay"><p class="tag">WitLap · ${i === 2 ? "Technical report" : i === 1 ? "Research proposal" : "Design note"} · December 2026</p><p>${lead}</p><h3>Inside the game</h3><p>${body}</p><h3>Limits</h3><p>${limit}</p>${i === 2 ? '<p><a href="https://github.com/pushp314/WitLap/blob/v4/launch-candidate/tests/v4.test.mjs" target="_blank" rel="noopener noreferrer">Inspect the test cases ↗</a></p>' : ""}<h3>Read the evidence</h3>${ids.map(citation).join("")}</div>`;
}
export function noteTitle(i: number) {
  return noteList[i][0];
}
export function shelf(route: string, demo: boolean) {
  const tabs = [
    ["discover", "Research"],
    ["notes", "WitLap notes"],
    ["books", "Books"],
  ];
  const labels =
    route === "books"
      ? [
          "Books",
          "Stories to think through",
          "Read a little, make a decision, then see what changes.",
          "/reader.webp",
        ]
      : route === "notes"
        ? [
            "WitLap notes",
            "Inside the game",
            "Our design notes, proposed research and software tests. None has been peer reviewed.",
            "/coder.webp",
          ]
        : [
            "Research",
            "Show me the evidence",
            "Explore the research behind each design choice, with a summary and a link to the original source.",
            "/detective.webp",
          ];
  return `<section class="shelf"><div class="shelfTop"><div><div class="tag">WitLap Library</div><h1>${labels[1]}</h1><p>${labels[2]}</p></div><img alt="" src="${labels[3]}"></div>
 <div class="shelfNav" role="group" aria-label="Library sections">${tabs.map(([k, t]) => `<button data-act="${k}" ${route === k ? 'aria-current="page"' : ""}>${t}</button>`).join("")}</div>
 ${
   route === "books"
     ? `<div class="volumes">${books.map(([, name, desc, count, art], i) => `<article><div class="cover vol${i}"><small>WITLAP &nbsp; / &nbsp; 0${i + 1}</small><strong>${name}</strong><img alt="" src="${art}"></div><div><div class="tag">${count}</div><h2>${name}</h2><p>${desc}</p><b>Coming soon</b>${api.enabled && !demo ? `<button data-act="book" data-idx="${i}" class="minor">Check my access</button>` : ""}</div></article>`).join("")}</div><p class="readerHelp">After purchase, sign in to read here. No downloadable edition. Sales are not open yet.</p>`
     : route === "notes"
       ? `<div class="notes">${noteList.map(([title, desc], i) => `<button data-act="article" data-idx="${i}"><span class="tag">${["Design note", "Research proposal", "Technical report"][i]}</span><strong>${title}</strong><span>${desc}</span><b>Read more →</b></button>`).join("")}</div>`
       : `<div class="searchrow"><input type="search" id="paperSearch" placeholder="Search by topic or author" aria-label="Search by topic or author"><span id="found" aria-live="polite">${refs.length} sources</span></div>
 <div class="referenceList">${refs.map((_, j) => citation(j + 1)).join("")}</div><p class="readerHelp">A source may open an abstract or a publisher’s page. Some papers require journal access.</p><button data-act="research" class="link">How scoring works →</button>`
 }</section>`;
}
document.addEventListener("input", (e) => {
  const el = e.target;
  if (!(el instanceof HTMLInputElement) || el.id !== "paperSearch") return;
  const q = el.value.trim().toLowerCase();
  let n = 0;
  document
    .querySelectorAll<HTMLElement>(".referenceList .paper")
    .forEach((b) => {
      b.hidden = !b.textContent?.toLowerCase().includes(q);
      if (!b.hidden) n++;
    });
  document.getElementById("found")!.textContent = n
    ? n + " source" + (n === 1 ? "" : "s")
    : "No matches";
});
export function readerPage(
  title: string,
  data: { body: string; total: number },
  page: number,
) {
  return `<div class="bookPage"><p class="tag">${title} · ${page} / ${data.total}</p><p class="prose">${esc(data.body)}</p><div class="turn"><button class="minor" data-act="previousPage" ${page === 1 ? "disabled" : ""}>Previous</button><button class="minor" data-act="nextPage" ${page >= data.total ? "disabled" : ""}>Next page</button></div></div>`;
}

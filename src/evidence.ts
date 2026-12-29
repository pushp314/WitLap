// The numbered entries double as stable anchors in downloadable reports.
export const sources = [
  [
    "Trying first",
    "Buçinca, Malaya & Gajos · 2021",
    "https://doi.org/10.1145/3449287",
    "In a 199-person experiment, adding deliberate steps reduced overreliance on incorrect advice in that setting. Some effective interfaces were liked less. Our scripted puzzles are a different setting.",
  ],
  [
    "Advice in both directions",
    "Schemmer et al. · 2023",
    "https://arxiv.org/abs/2302.02187",
    "Distinguishing useful acceptance from justified self-reliance motivates our two counts. Two suggestions per lap cannot measure a personal tendency to trust AI.",
  ],
  [
    "Remembering a passage",
    "Roediger & Karpicke · 2006",
    "https://pubmed.ncbi.nlm.nih.gov/16507066/",
    "Retrieving prose helped later recall on delayed tests in these experiments. Our yes/no rule question mixes recognition with reasoning and allows rereading. It is not a memory test.",
  ],
  [
    "Trying again later",
    "Cepeda et al. · 2006",
    "https://pubmed.ncbi.nlm.nih.gov/16719566/",
    "A review of verbal learning studies motivates spacing practice. The best gap depends on the learning goal. Three days is our starting interval. These experiments do not establish the best timing for our puzzles.",
  ],
  [
    "Useful explanations",
    "Wisniewski, Zierer & Hattie · 2020",
    "https://pubmed.ncbi.nlm.nih.gov/32038429/",
    "Feedback effects varied across studies and with information provided. We show the calculation or exception behind the answer so you can check the reasoning.",
  ],
  [
    "Everyday maths",
    "OECD · PISA 2022 mathematics framework",
    "https://www.oecd.org/en/publications/pisa-2022-assessment-and-analytical-framework_dfe0bf9c-en/full-report/component-3.html",
    "Using quantities, relationships and data in everyday settings informs our prices, tickets and rate problems. These are original practice items. OECD did not assess or endorse them.",
  ],
  [
    "Reading a rule",
    "OECD · PISA 2018 reading framework",
    "https://www.oecd.org/en/publications/pisa-2018-results-volume-i_5f07c754-en/full-report/component-7.html",
    "Locating and combining details motivates the rule-and-exception format. Each answer follows from the printed passage. We do not assign a reading level.",
  ],
  [
    "Responding and withholding",
    "Robertson et al. · 1997",
    "https://pubmed.ncbi.nlm.nih.gov/9204482/",
    "A published sustained-attention task used frequent responses and rare occasions to withhold them. Our minute of shapes changes the stimuli, timings, duration and scoring. It is a new exercise.",
  ],
  [
    "Speed and accuracy",
    "Seli et al. · 2013",
    "https://pubmed.ncbi.nlm.nih.gov/23055171/",
    "Changing response delay affected mistaken responses. Tapping too early can look like missing a cue, so one mistake cannot tell us why it happened.",
  ],
  [
    "Phone and keyboard timing",
    "Pronk et al. · 2020",
    "https://pubmed.ncbi.nlm.nih.gov/31823223/",
    "Browser and input timing can vary. We count responses within a window rather than ranking people by milliseconds. Even counts can be affected near a boundary.",
  ],
  [
    "Limits of a single result",
    "Hedge, Powell & Sumner · 2018",
    "https://pubmed.ncbi.nlm.nih.gov/28726177/",
    "Group effects can coexist with unreliable differences between people. This pilot lacks test–retest evidence, norms and clinical cutoffs. We do not rank players.",
  ],
  [
    "What transfers to everyday life?",
    "Simons et al. · 2016",
    "https://pubmed.ncbi.nlm.nih.gov/27697851/",
    "Practising a task can improve performance on that task. Evidence for broad changes in daily life is much weaker. A high score cannot establish healthy cognition.",
  ],
  [
    "When to ask for help",
    "NHS · Memory loss",
    "https://www.nhs.uk/symptoms/memory-loss-amnesia/",
    "Sleep difficulties and stress are among many possible factors in memory problems. If memory difficulties affect everyday life, speak with a healthcare professional. A game cannot identify a cause.",
  ],
  [
    "Why there is no ADHD score",
    "CDC · ADHD diagnosis",
    "https://www.cdc.gov/adhd/diagnosis/index.html",
    "No single test diagnoses ADHD. A qualified professional considers symptoms, their impact and other explanations. This report cannot diagnose or rule out a condition.",
  ],
] as const;
export const limits =
  "This describes one practice session. It cannot measure your attention span in minutes, assess brain health, identify causes or diagnose a condition.";
export const help =
  "If memory or concentration problems keep interfering with daily life, talk to a healthcare professional, whatever your score.";
export const focusRule =
  "60 shapes, one per second. Tap once for each of 48 circles. Wait for each of 12 diamonds. The first response in each one-second window counts, including the short gap.";
export const byCard = [
  [1, 2, 5, 6],
  [3, 5, 7],
  [5, 6],
  [1, 2, 5],
  [5, 6],
];
export const fieldNote =
  "Original WitLap exercises, with selected scenarios adapted from One Try Before AI. The studies inform the design. They do not validate these questions, the timing or any individual score.";
export function research() {
  const markup = `<div class="evidence"><div class="tag">Method 2.1 · 29 Dec 2026</div><h3>What the evidence supports</h3><p>${fieldNote}</p>
 <h4>How we mark the five puzzles</h4><p>One point per correct answer. “First” is your first submitted answer. “Final” includes revisions. A reread is allowed and labelled. There is no speed bonus.</p>
 <p>When you start right and Pip is wrong, we count moves to Pip’s exact answer. When you start wrong and Pip is right, we count corrections. Other cases stay out of these counts. Zero opportunities means there was nothing to measure.</p>
 <h4>Where the questions come from</h4><p>Prices, tickets and rates have worked calculations [5, 6]. Reading uses a stated rule [3, 7]. The checks use logic, a counterexample or a calculation. Advice is scripted and always follows a first answer [1, 2]. Revisit a rule later [4].</p>
 <p>The backpack, delivery boundary and averages draw on book days 1, 4 and 5. The 80% claim and import queue draw on days 3 and 12. Creative planning and debate have no single answer, so we keep them out of this score.</p>
 <h4>Practice, motivation and memory</h4><p>Three days is a test interval, not a universal optimum [4]. A replay may be familiar, especially after previewing the solution. Memory checks are self-rated. Coding and maths accept exact numerical answers. Reading allows a labelled reread. Writing gets an example and no grade.</p><p>A personal cue draws on <a href="https://doi.org/10.1002/ejsp.674" target="_blank" rel="noopener noreferrer">Lally et al. (2010), everyday habits</a>. Choice and useful feedback draw on <a href="https://doi.org/10.1016/j.cedpsych.2020.101860" target="_blank" rel="noopener noreferrer">Ryan &amp; Deci (2020), motivation</a>. Neither study tested WitLap.</p>
 <h4>What the focus round counts</h4><p>${focusRule} Each half has 24 circles and 6 diamonds. Four practice shapes are excluded. We discard interrupted rounds. The shape design and one-minute length are product choices [8–11].</p>
 <div class="caution"><b>What we cannot conclude</b><p>${limits} ${help} [11–14]</p></div>
 <h4>Read the original sources</h4><p>These links open the paper, abstract, framework or public guidance. WitLap has no clinical validation or endorsement from these authors.</p>
 ${sources.map(([title, credit, link, body], i) => `<details><summary>${i + 1}. ${title}</summary><p>${body}</p><a target="_blank" rel="noreferrer noopener" href="${link}">${credit} ↗</a></details>`).join("")}</div>`;
  return markup.replace(/\[([0-9, –]+)\]/g, (_, group: string) => {
    const ends = group.split("–").map(Number);
    const nums =
      ends.length === 2
        ? Array.from({ length: ends[1] - ends[0] + 1 }, (_, i) => ends[0] + i)
        : group.split(",").map(Number);
    return nums
      .map(
        (n) =>
          `<button class="refJump" data-act="reference" data-idx="${n - 1}" aria-label="Read source ${n}">[${n}]</button>`,
      )
      .join(" ");
  });
}

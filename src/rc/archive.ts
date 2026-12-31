// Display the recorded V4 summary only. Do not import a question bank or recalculate answers.
export function archive(store: Pick<Storage, "getItem">) {
  const source = store.getItem("witlap:lap:1");
  if (!source) return [];
  if (source.length > 262144) throw Error("size");
  const raw = JSON.parse(source);
  if (!Array.isArray(raw.history) || raw.history.length > 30)
    throw Error("format");
  let last = -1;
  return raw.history
    .map(
      (h: {
        day: number;
        initial: number;
        final: number;
        detail?: { day: number };
        round?: { day: number };
      }) => {
        if (
          !Number.isSafeInteger(h.day) ||
          h.day <= last ||
          h.day > 100000 ||
          ![h.initial, h.final].every(
            (n) => Number.isInteger(n) && n >= 0 && n <= 5,
          )
        )
          throw Error("score");
        last = h.day;
        return {
          day: h.day,
          first: h.initial,
          final: h.final,
          details: h.detail?.day === h.day,
          focus: h.round?.day === h.day,
        };
      },
    )
    .reverse();
}

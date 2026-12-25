// How a round of tests is shared out, and what its marks say together. The same on the server and in the page.
/** The people for tests in this order, given how many steps each has: everybody gets tests that belong together, with about as many steps as the others. */
export function share(sizes, people) {
  const all = sizes.map((n) => Math.max(1, n)),
    total = all.reduce((a, b) => a + b, 0);
  let before = 0;
  return all.map((n) => {
    const who = people[Math.floor((before / total) * people.length)] ?? null;
    before += n;
    return who;
  });
}
/** What the marks on the steps say together. Nothing, as long as one is missing and none went wrong. */
export const decide = (marks) =>
  marks.includes('fail')
    ? 'fail'
    : marks.includes('blocked')
      ? 'blocked'
      : !marks.length || marks.some((x) => !x)
        ? null
        : marks.includes('pass')
          ? 'pass'
          : 'skip';
/** Folder by folder, and in a folder as they were written. */
export const inOrder = (a, b) => a.folder.localeCompare(b.folder, undefined, { numeric: true }) || a.num - b.num;

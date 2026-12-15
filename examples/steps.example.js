// Example steps file for audit.js. Each state is opened in order on the same page,
// then audited (axe in both themes, tap targets, small text, reflow, spacing, motion)
// and screenshotted at desktop, tablet and phone widths.
//
//   name   label used in the report and the screenshot file names
//   scope  CSS selector to audit for this state (omit for the whole page)
//   run    async (page) => { ... } using the Playwright page API
//
// Try it on the sample page in this folder:
//   npx http-server examples -p 8080   (or any static server)
//   node audit.js http://localhost:8080/sample.html --steps examples/steps.example.js
module.exports = [
  // Open every <details> so folded content is checked too
  { name: 'folds open', run: (p) => p.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; })) },

  // Fill a form so the result state is checked, not just the empty page
  { name: 'result', scope: 'main', run: async (p) => {
    await p.fill('#amount', '420000');
    await p.click('button[type=submit]');
    await p.waitForSelector('#result:not(:empty)');
  } },

  // Open a dialog or bottom sheet and audit only that
  { name: 'share dialog', scope: 'dialog[open]', run: (p) => p.click('#share') },
];

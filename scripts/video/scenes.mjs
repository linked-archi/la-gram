/**
 * The user-guide video: one entry per scene. `narration` is spoken and becomes
 * the subtitle; `steps` is what the viewer sees while it is spoken. Edit here,
 * then re-run the pipeline (see README.md).
 *
 * Helpers passed to steps: { page, shape, select, showTab, click, pause }.
 */
export const SCENES = [
  {
    id: '01-intro',
    title: 'Welcome to la-gram',
    narration:
      'This is la-gram, a semantic modeller for enterprise architecture. The model is RDF, and everything ' +
      'you see, the diagram, the model tree and the properties, is a view of that one model. ' +
      "We'll walk through Acme's online shop.",
    async steps({ pause }) {
      await pause(1500);
    },
  },
  {
    id: '02-canvas',
    title: 'Drawing on the canvas',
    narration:
      'Select an element on the canvas, and its context pad offers only the relationships the metamodel allows, ' +
      'in the order it proposes them. Here, the web shop.',
    async steps({ select, pause }) {
      await select('web-shop');
      await pause(1200);
    },
  },
  {
    id: '03-properties',
    title: 'Properties and appearance',
    narration:
      "The properties panel shows what the element's type declares. On the appearance tab you set colours, " +
      'fonts, figures and labels, for each placement and each audience.',
    async steps({ select, showTab, click }) {
      await select('web-shop');
      await showTab('properties');
      await click('property-panel .vtab[data-tab="appearance"]');
    },
  },
  {
    id: '04-validation',
    title: 'Validation as you edit',
    narration:
      "Validation runs in the background as you edit, using the metamodel's shapes and rules. " +
      'Here it warns that gift wrapping is not realized by anything.',
    async steps({ showTab, page }) {
      await showTab('validation');
      await page.locator('validation-panel .result-item.warning').first().hover();
    },
  },
  {
    id: '05-tree',
    title: 'Model tree and filters',
    narration:
      'The model tree lists every element, by type or in folders. Filters narrow it down: ' +
      'for example, elements that appear in no view.',
    async steps({ click }) {
      await click('model-explorer .filter-options-btn');
      await click('model-explorer .filter-options [data-condition="in-no-view"] input');
    },
  },
  {
    id: '06-sparql',
    title: 'Queries and model questions',
    narration:
      'Ask the model questions. The metamodels ship ready-made questions, and you can write your own SPARQL, ' +
      'with results drawn as a view.',
    async steps({ showTab, click }) {
      await showTab('sparql');
      await click('sparql-editor .questions-btn');
    },
  },
  {
    id: '07-graph',
    title: 'The relationship graph',
    narration:
      "The graph tab shows an element's neighbourhood. Choose the depth and the layout to explore how things connect.",
    async steps({ select, showTab, click, page }) {
      await select('web-shop');
      await showTab('graph');
      await click('graph-panel .depth button[data-depth="2"]');
      await page.locator('graph-panel select[aria-label="Layout"]').selectOption('force');
    },
  },
  {
    id: '08-rdf',
    title: 'Under the hood: RDF',
    narration:
      'And the RDF panel shows the triples behind the current view. Nothing is hidden: your model is open, standard data.',
    async steps({ click }) {
      await click('app-toolbar button[data-command="toggle-rdf"]');
    },
  },
  {
    id: '09-metamodels',
    title: 'Any metamodel',
    narration:
      'Finally, la-gram has no code for any one language. ArchiMate and other metamodels are bundled, ' +
      'the Linked.Archi catalogue loads on demand, and you can load your own. Thanks for watching.',
    async steps({ click }) {
      await click('app-toolbar button[data-menu="metamodels"]');
    },
  },
];

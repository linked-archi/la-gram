// Panels — palette, property, explorer, validation, SPARQL editor
export { PalettePanel, type PaletteDragDetail } from './palette-panel.js';
export {
  PropertyPanel,
  type PropertyEntry,
  type PropertyEditDetail,
  buildPropertyEntries,
} from './property-panel.js';
export { type ShaclPropertyShape, extractShaclShapes } from '../property-shapes.js';
export {
  ModelExplorer,
  type TreeNode,
  type TreeNodeKind,
  type ExplorerSelectDetail,
  type ExplorerActivateDetail,
  type ExplorerAction,
  type ExplorerActionDetail,
  type ExplorerDragDetail,
  buildModelTree,
  filterTree,
  actionsFor,
  iriFragment,
} from './model-explorer.js';
export {
  SparqlEditor,
  type ResultsViewRequestDetail,
  type SparqlSelectDetail,
  type QueryExecuteDetail,
  sparqlStreamParser,
  sparqlLanguage,
  buildPrefixCompletions,
  extractColumns,
  termValue,
  curieOf,
  projectedVariables,
  resultIris,
} from './sparql-editor.js';
export {
  ValidationPanel,
  type ValidationNavigateDetail,
  type ValidationHighlightDetail,
  type GroupedResults,
  iriLabel,
  groupBySeverity,
  buildSummary,
  extractViolatedIris,
} from './validation-panel.js';

// Views — catalog, matrix
export { CatalogView, type CatalogSelectDetail } from './catalog-view.js';
export { type CatalogEditDetail, iriLabel as catalogIriLabel } from './catalog-edits.js';
export { type CatalogRow, type CatalogColumn, discoverColumns, buildCatalogRows } from './catalog-rows.js';

export {
  MatrixView,
  type MatrixHeader,
  type MatrixCell,
  type MatrixCellClickDetail,
  type MatrixData,
  iriLabel as matrixIriLabel,
  collectHeaders,
  buildMatrixData,
  cellKey,
} from './matrix-view.js';

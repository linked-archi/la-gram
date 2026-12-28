/**
 * The notice that is shown in place of a diagram while the open model has no view (key design decision 150).
 *
 * la-gram gives a view to every model that it creates, and to every file that it opens. It takes the model of a
 * collaboration room as it is, and that model can have no view: another kind of client made the room, or two people
 * each deleted one of the last two views at the same moment. The notice covers the canvas, because something that is
 * drawn there would belong to no view.
 */

/**
 * Creates the notice, with a button that makes the first diagram. The caller puts the notice into a pane and removes it.
 *
 * @param onNewDiagram Called when the button is clicked.
 */
export function noViewNotice(onNewDiagram: () => void): HTMLElement {
  const notice = document.createElement('div');
  notice.className = 'la-no-view';
  const text = document.createElement('p');
  text.setAttribute('role', 'status');
  text.textContent = 'This model has no view. Create a diagram to start drawing.';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'la-button primary';
  button.textContent = 'New diagram…';
  button.addEventListener('click', onNewDiagram);
  notice.append(text, button);
  return notice;
}

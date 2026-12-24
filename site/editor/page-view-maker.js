// View Maker page (placeholder for now): a plain title only. Its own build replaces this file and page-view-maker.css.
export function mountPage({ root }) {
  const title = Object.assign(document.createElement('h1'), { className: 'page-title', textContent: 'View Maker' });
  root.prepend(title);
}

// Splat Viewer page (placeholder for now): a plain title only. Its own build replaces this file and page-splat-viewer.css.
export function mountPage({ root }) {
  const title = Object.assign(document.createElement('h1'), { className: 'page-title', textContent: 'Splat Viewer' });
  root.prepend(title);
}

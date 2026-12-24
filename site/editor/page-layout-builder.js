// Layout Builder page (placeholder for now): a plain title only. Its own build replaces this file and page-layout-builder.css.
export function mountPage({ root }) {
  const title = Object.assign(document.createElement('h1'), { className: 'page-title', textContent: 'Layout Builder' });
  root.prepend(title);
}

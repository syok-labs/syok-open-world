// Mesh Maker page (placeholder for now): a plain title only. Its own build replaces this file and page-mesh-maker.css.
export function mountPage({ root }) {
  const title = Object.assign(document.createElement('h1'), { className: 'page-title', textContent: 'Mesh Maker' });
  root.prepend(title);
}

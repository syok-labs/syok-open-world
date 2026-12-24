// Picture Maker page (placeholder for now): a plain title only. Its own build replaces this file and page-picture-maker.css.
export function mountPage({ root }) {
  const title = Object.assign(document.createElement('h1'), { className: 'page-title', textContent: 'Picture Maker' });
  root.prepend(title);
}

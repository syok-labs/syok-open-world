// Settings page (placeholder for now): a plain title only. Its own build replaces this file and page-settings.css.
export function mountPage({ root }) {
  const title = Object.assign(document.createElement('h1'), { className: 'page-title', textContent: 'Settings' });
  root.prepend(title);
}

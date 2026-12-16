'use strict';

const list = document.getElementById('operation-list');
const output = document.getElementById('response-output');
const form = document.getElementById('request-form');
const methodField = document.getElementById('request-method');
const pathField = document.getElementById('request-path');
const bodyField = document.getElementById('request-body');

function makeOperation(method, path, summary) {
  const article = document.createElement('article');
  article.className = 'panel-card api-operation';
  const heading = document.createElement('h3');
  const methodLabel = document.createElement('span');
  methodLabel.className = `api-method api-method-${method}`;
  methodLabel.textContent = method.toUpperCase();
  const pathLabel = document.createElement('code');
  pathLabel.textContent = path;
  heading.append(methodLabel, document.createTextNode(' '), pathLabel);
  const description = document.createElement('p');
  description.textContent = summary;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'secondary-button';
  button.textContent = 'Use operation';
  button.addEventListener('click', () => {
    methodField.value = method.toUpperCase();
    pathField.value = path.replaceAll('{courseId}', '00000000-0000-4000-8000-000000000000')
      .replaceAll('{notificationId}', '00000000-0000-4000-8000-000000000000')
      .replaceAll('{scheduleId}', '00000000-0000-4000-8000-000000000000');
    bodyField.value = method === 'get' || method === 'delete' ? '' : '{}';
    pathField.focus();
  });
  article.append(heading, description, button);
  list.append(article);
}

async function loadOperations() {
  try {
    const response = await fetch('/openapi.yaml', { cache: 'no-store' });
    if (!response.ok) throw new Error('OpenAPI document is unavailable.');
    const lines = (await response.text()).split(/\r?\n/);
    let currentPath = '';
    let currentMethod = '';
    let summary = '';
    const addCurrent = () => { if (currentPath && currentMethod) makeOperation(currentMethod, currentPath, summary || currentMethod.toUpperCase()); };
    for (const line of lines) {
      const pathMatch = line.match(/^  (\/[^:]+):$/);
      const methodMatch = line.match(/^    (get|post|put|patch|delete):$/);
      const summaryMatch = line.match(/^      summary: (.*)$/);
      if (pathMatch) {
        addCurrent();
        currentPath = pathMatch[1];
        currentMethod = '';
        summary = '';
      } else if (methodMatch) {
        addCurrent();
        currentMethod = methodMatch[1];
        summary = '';
      } else if (summaryMatch) {
        summary = summaryMatch[1].replace(/^['"]|['"]$/g, '');
      }
    }
    addCurrent();
    if (!list.childElementCount) throw new Error('OpenAPI document has no operations.');
  } catch (error) {
    const message = document.createElement('p');
    message.className = 'empty-state';
    message.textContent = error.message;
    list.replaceChildren(message);
  }
}

function csrfToken() {
  const item = document.cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith('nanhu_csrf='));
  return item ? item.slice('nanhu_csrf='.length) : '';
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const path = pathField.value.trim();
    const target = new URL(path, location.origin);
    if (!path.startsWith('/') || target.origin !== location.origin) throw new Error('Use a same-origin path beginning with /.');
    const method = methodField.value;
    const headers = new Headers();
    const options = { method, headers, credentials: 'same-origin', cache: 'no-store' };
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      headers.set('X-CSRF-Token', csrfToken());
      headers.set('Origin', location.origin);
      if (bodyField.value.trim()) {
        JSON.parse(bodyField.value);
        headers.set('Content-Type', 'application/json');
        options.body = bodyField.value;
      }
    }
    const response = await fetch(target, options);
    const text = response.status === 204 ? '' : await response.text();
    output.textContent = `HTTP ${response.status}\n${text ? (() => { try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text; } })() : ''}`;
  } catch (error) {
    output.textContent = error.message;
  }
});

loadOperations();

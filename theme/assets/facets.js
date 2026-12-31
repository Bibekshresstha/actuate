/* <facet-form>: filters, sort, pagination and view toggle without page reloads.
   Each change fetches the section through the Section Rendering API
   (?section_id=...) and swaps the parts marked data-facets-part. */
import { defineElement, failedByLeaving } from '@theme/global';

const cache = new Map();

class FacetForm extends HTMLElement {
  connectedCallback() {
    this.form = this.querySelector('form');
    this.sectionId = this.dataset.section;
    this.form.addEventListener('change', (event) => {
      if (event.target.closest('price-range') && event.target.matches('[data-thumb]')) return;
      this.submit();
    });
    this.form.addEventListener('submit', (event) => {
      event.preventDefault();
      this.submit();
    });
    if (!FacetForm.wired) wireDocument();
  }

  submit() {
    const params = new URLSearchParams();
    for (const [key, value] of new FormData(this.form)) {
      if (value !== '') params.append(key, String(value));
    }
    applySort(params);
    const query = params.toString();
    navigate(`${window.location.pathname}${query ? `?${query}` : ''}`, this.sectionId);
  }
}

/* The sort menu adds sort_by unless it shows the default order. */
function applySort(params) {
  const sort = document.querySelector('[data-sort]');
  if (sort && sort.value && sort.value !== (sort.dataset.default || 'manual')) params.set('sort_by', sort.value);
  else params.delete('sort_by');
}

/* A sort change re-runs the filters form, or, on a page without filters, the current query. */
function submitSort() {
  const facetForm = document.querySelector('facet-form');
  if (facetForm) {
    facetForm.submit();
    return;
  }
  const params = new URLSearchParams(window.location.search);
  params.delete('page');
  applySort(params);
  const query = params.toString();
  navigate(`${window.location.pathname}${query ? `?${query}` : ''}`);
}

function sectionIdOnPage() {
  return document.querySelector('facet-form')?.dataset.section ?? document.querySelector('[data-facets-section]')?.dataset.facetsSection;
}

async function navigate(url, sectionId = sectionIdOnPage(), push = true) {
  if (!sectionId) {
    window.location.href = url;
    return;
  }
  const target = new URL(url, window.location.origin);
  const fetchUrl = new URL(target);
  fetchUrl.searchParams.set('section_id', sectionId);
  const results = document.querySelector('[data-facets-part="results"]');
  results?.setAttribute('aria-busy', 'true');
  try {
    let html = cache.get(fetchUrl.href);
    if (!html) {
      const response = await fetch(fetchUrl);
      if (!response.ok) throw new Error(String(response.status));
      html = await response.text();
      cache.set(fetchUrl.href, html);
    }
    swap(html);
    if (push) window.history.pushState({ facets: true }, '', `${target.pathname}${target.search}`);
  } catch (error) {
    // The page is already going somewhere else; otherwise load the filtered page in full.
    if (!(await failedByLeaving(error))) window.location.href = url;
  } finally {
    document.querySelector('[data-facets-part="results"]')?.removeAttribute('aria-busy');
  }
}

function swap(html) {
  const fresh = new DOMParser().parseFromString(html, 'text/html');
  const focusedId = document.activeElement?.id;
  const openState = [...document.querySelectorAll('facet-form details')].map((details) => details.open);
  for (const part of document.querySelectorAll('[data-facets-part]')) {
    const next = fresh.querySelector(`[data-facets-part="${part.dataset.facetsPart}"]`);
    if (next) part.replaceWith(document.importNode(next, true));
  }
  document.querySelectorAll('facet-form details').forEach((details, index) => {
    if (openState[index] !== undefined) details.open = openState[index];
  });
  applyView(localStorage.getItem('actuate:view'));
  if (focusedId) document.getElementById(focusedId)?.focus({ preventScroll: true });
}

function applyView(view) {
  if (view !== 'grid' && view !== 'list') return;
  const grid = document.querySelector('[data-product-grid]');
  grid?.classList.toggle('is-list', view === 'list');
  for (const button of document.querySelectorAll('[data-view]')) {
    button.setAttribute('aria-pressed', String(button.dataset.view === view));
  }
}

function wireDocument() {
  FacetForm.wired = true;
  document.addEventListener('click', (event) => {
    const link = event.target.closest('[data-facet-link]');
    if (link && link.origin === window.location.origin) {
      event.preventDefault();
      const isPage = link.closest('.pagination');
      navigate(link.href).then(() => {
        if (isPage) document.querySelector('[data-collection]')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      return;
    }
    const viewButton = event.target.closest('[data-view]');
    if (viewButton) {
      localStorage.setItem('actuate:view', viewButton.dataset.view);
      applyView(viewButton.dataset.view);
    }
  });
  document.addEventListener('change', (event) => {
    if (event.target.matches('[data-sort]')) submitSort();
  });
  window.addEventListener('popstate', () => navigate(window.location.href, undefined, false));

  // Phones: the filters move into the drawer while it is open, and back after.
  document.addEventListener('dialog:open', (event) => {
    const slot = event.target.querySelector('[data-filters-slot]');
    const filters = document.querySelector('[data-facets-part="filters"]');
    if (slot && filters) slot.append(filters);
  });
  document.addEventListener(
    'close',
    (event) => {
      if (!event.target.querySelector?.('[data-filters-slot]')) return;
      const home = document.querySelector('[data-filters-home]');
      const filters = document.querySelector('[data-facets-part="filters"]');
      if (home && filters) home.append(filters);
    },
    true,
  );
  try {
    applyView(localStorage.getItem('actuate:view'));
  } catch {
    /* no storage */
  }
}

/* A control whose shown value is no longer the one the page was rendered with. The price thumbs
   are left out: price-range.js places them itself, and they stay disabled until it has. */
function changedSinceRender(control) {
  if (control.disabled || control.matches('[data-thumb]')) return false;
  if (control instanceof HTMLSelectElement) {
    const rendered = [...control.options].find((option) => option.defaultSelected) ?? control.options[0];
    return Boolean(rendered) && control.value !== rendered.value;
  }
  if (!(control instanceof HTMLInputElement) || control.type === 'hidden') return false;
  if (control.type === 'checkbox' || control.type === 'radio') return control.checked !== control.defaultChecked;
  return control.value !== control.defaultValue;
}

defineElement('facet-form', FacetForm);
// Pages without filters still sort, page and switch views here.
if (!FacetForm.wired) wireDocument();

// A sort or filter picked while this module was still loading fired its change event before
// anyone listened: the menu shows it, the results don't. Apply it now. (A browser that restores
// form state on reload lands here too, and the results then match what the controls show.)
{
  const form = document.querySelector('facet-form')?.form;
  const controls = form ? [...form.elements] : [...document.querySelectorAll('[data-sort]')];
  if (controls.some(changedSinceRender)) submitSort();
}

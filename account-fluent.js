(() => {
  // Reveal an editor before the browser focuses a field that failed validation.
  document.getElementById('staffForm').addEventListener('invalid', event => {
    const field = event.target;
    const section = field.closest('.account-fold');
    const disclosure = section?.querySelector('.account-fold-toggle[aria-expanded="false"]');
    disclosure?.click();
    const card = field.closest('.employee-account');
    if (card) {
      card.hidden = false;
      card.querySelector('.employee-toggle[aria-expanded="false"]')?.click();
      card.querySelector('[data-tab="account"]')?.click();
    }
  }, true);
})();

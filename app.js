(() => {
  const intro = document.getElementById('intro');
  const home = document.getElementById('home');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // No artificial long wait: reveal once the page's essential assets are ready.
  const revealHome = () => {
    window.setTimeout(() => {
      intro.classList.add('hide');
      home.classList.add('ready');
      home.setAttribute('aria-hidden', 'false');
    }, reducedMotion ? 0 : 2900);
  };
  if (document.readyState === 'complete') revealHome();
  else window.addEventListener('load', revealHome, { once: true });

  const choices = document.querySelectorAll('.menu-option');
  const selectedMessage = document.getElementById('selectedMessage');
  const selectedText = document.getElementById('selectedText');
  const responseMessage = document.getElementById('responseMessage');
  const responseTitle = document.getElementById('responseTitle');
  const responseBody = document.getElementById('responseBody');

  choices.forEach((button) => {
    button.addEventListener('click', () => {
      const choice = button.dataset.choice;
      selectedText.textContent = choice;
      responseTitle.textContent = `${choice} selected`;
      responseBody.textContent = button.dataset.description;
      selectedMessage.hidden = false;
      responseMessage.hidden = false;
      responseMessage.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'nearest' });
      choices.forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
    });
  });

  const mobileMenuButton = document.getElementById('mobileMenuButton');
  const nav = document.querySelector('.desktop-nav');
  mobileMenuButton.addEventListener('click', () => {
    const isOpen = nav.classList.toggle('open');
    mobileMenuButton.setAttribute('aria-expanded', String(isOpen));
    mobileMenuButton.setAttribute('aria-label', isOpen ? 'Close navigation' : 'Open navigation');
  });
  nav.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => {
    nav.classList.remove('open');
    mobileMenuButton.setAttribute('aria-expanded', 'false');
  }));

  document.getElementById('themeToggle').addEventListener('click', () => {
    document.body.classList.toggle('light-mode');
  });
})();
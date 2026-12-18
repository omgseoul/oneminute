(() => {
  const bottom = document.querySelector('.property-bottom');
  const reserveBottom = () => {
    const height = bottom.getBoundingClientRect().height;
    if (height > 0) document.documentElement.style.setProperty('--property-bottom-height', height + 'px');
  };
  if (window.ResizeObserver) new ResizeObserver(reserveBottom).observe(bottom, {box: 'border-box'});
  addEventListener('resize', reserveBottom);
  reserveBottom();
  const more = document.getElementById('propertyMore');
  document.getElementById('propertyMoreButton').onclick = () => more.showModal();
  document.getElementById('propertyMoreClose').onclick = () => more.close();
})();

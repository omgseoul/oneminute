// Small OMS status illustrations: a friendly door, broom, envelope and crown.
const svg=(body,color='#527ba5')=>`<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><g stroke="${color}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`;
export const icons={
 Checkin:svg('<path fill="#e4f4ed" d="M7 21V4a1 1 0 0 1 1-1h11v18Z"/><path d="M10 8h.1M16 8h.1m-5 3q2 2 4 0M2 16h10m-3-3 3 3-3 3"/>','#427e6b'),
 Checkout:svg('<path fill="#f4eafa" d="M5 21V4a1 1 0 0 1 1-1h11v18Z"/><path d="M8 8h.1M14 8h.1m-5 3q2 2 4 0M12 16h10m-3-3 3 3-3 3"/>','#8568a8'),
 Cleaning:svg('<path d="m16 3-6 11"/><path fill="#fff0ce" d="m7 11 6 3-2 7H2Z"/><path d="m6 17-1 3m4-2-1 3M19 10v4m-2-2h4M19 3v2"/>','#b28a42'),
 Pinsent:svg('<rect x="2" y="5" width="20" height="14" rx="5" fill="#e4efff"/><path d="m3 7 9 7 9-7m-13 9 3 3 5-5"/>','#4d7da9'),
 VIP:svg('<path fill="#fff0c7" d="m3 7 5 4 4-7 4 7 5-4-2 13H5Z"/><path d="M8 15h.1M16 15h.1m-6 2q2 2 4 0"/>','#b58a37')
};
export function statusIcon(name){return `<span class="status-icon" title="${name}" aria-label="${name}">${icons[name]||''}</span>`}
export function channelIcon(name){return `<img src="assets/booking-channels/${['booking','airbnb','agoda','direct'].includes(name)?name:'direct'}.svg" alt="" draggable="false">`}

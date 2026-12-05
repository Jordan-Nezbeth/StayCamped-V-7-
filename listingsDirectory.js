import { loadListings } from './loadListings.js';

const container = document.querySelector('#listing-container, #camper-listings');
container.setAttribute('aria-live', 'polite');

try {
  const listings = await loadListings();
  if (listings.length === 0) {
    container.textContent = 'No campers are listed right now.';
  } else {
    container.replaceChildren(...listings.map(renderListing));
  }
} catch {
  container.textContent = 'Camper listings are temporarily unavailable. Please try again shortly.';
}

function renderListing(listing) {
  const card = document.createElement('article');
  card.className = 'listing-card';
  card.style.cssText = 'background:#2a2a2a;border-radius:10px;padding:12px;width:min(100%,320px);margin:10px 0;box-sizing:border-box;';
  const title = document.createElement('h3');
  title.textContent = listing.camper_model || 'Camper';

  if (listing.image_url) {
    try {
      const url = new URL(listing.image_url, document.baseURI);
      if (url.protocol === 'https:' || url.protocol === 'http:') {
        const image = document.createElement('img');
        image.src = url.href;
        image.alt = title.textContent;
        image.loading = 'lazy';
        image.style.cssText = 'width:100%;height:200px;object-fit:cover;border-radius:8px;';
        card.append(image);
      }
    } catch {
      // The listing can still be displayed without its image.
    }
  }

  const location = document.createElement('p');
  location.textContent = [listing.campground, listing.site_number ? 'Site ' + listing.site_number : ''].filter(Boolean).join(' · ');
  card.append(title, location);
  return card;
}

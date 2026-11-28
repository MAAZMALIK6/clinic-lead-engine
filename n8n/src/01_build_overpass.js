// Turns each geocoded city into an Overpass query for clinics inside its bounding box.
const targets = $('Pick Targets').all().map(i => i.json);

const SELECTORS = {
  dental: (box) => `nwr["amenity"="dentist"]${box};nwr["healthcare"="dentist"]${box};`,
  'med spa': (box) =>
    `nwr["name"~"med ?spa|medspa|aesthetic|skin clinic|cosmetic|laser clinic|botox",i]${box};` +
    `nwr["healthcare:speciality"~"cosmetic|dermatology|aesthetic",i]${box};` +
    `nwr["shop"="beauty"]["beauty"~"skin|aesthetic|cosmetic|laser|botox",i]${box};`,
};

return $input.all().map((item, i) => {
  const t = targets[i] || {};
  let place;
  try { place = JSON.parse(item.json.data)[0]; } catch (e) { /* geocode failed */ }
  if (!place) return { json: { query: t.query, overpass_query: '', error: `could not find ${t.city}` } };
  const [s, n, w, e] = place.boundingbox.map(Number);
  const select = SELECTORS[t.niche] || SELECTORS.dental;
  return {
    json: {
      query: t.query,
      overpass_query: `[out:json][timeout:150];(${select(`(${s},${w},${n},${e})`)});out center tags 300;`,
    },
  };
});

// Turns OpenStreetMap results into new lead rows, skipping anything already in the sheet.
const targets = $('Pick Targets').all().map(i => i.json);
const existing = $('Read Leads').all().map(i => i.json).filter(r => r.id);

const domainOf = (url) => {
  try { return new URL(url).hostname.replace(/^www\./, '').toLowerCase(); } catch (e) { return ''; }
};
const withScheme = (url) => (!url ? '' : /^https?:\/\//i.test(url) ? url : 'https://' + url.replace(/^\/+/, ''));

// Chains, directories and social pages make poor first clients.
const SKIP_DOMAINS = [
  'aspendental.com', 'heartland.com', 'pacificdentalservices.com', 'mydentalcare.co.uk', 'bupa.co.uk',
  'bupa.com.au', 'smiledirectclub.com', 'facebook.com', 'instagram.com', 'linktr.ee', 'google.com',
  'business.site', 'yelp.com', 'zocdoc.com', 'healthgrades.com', 'nhs.uk', 'fresha.com', 'treatwell.co.uk',
];

// Med spa searches also catch nail/hair salons; keep only places that look like clinics.
const NOT_CLINIC = /nail|hair|barber|salon|lash|brow|wax|tann|massage|tattoo|beauty supply/i;
const CLINICISH = /aesthetic|med ?spa|medspa|laser|clinic|skin|derm|botox|inject|cosmetic surgery|plastic|md|medical/i;

// A med spa search can also return dentists (e.g. "cosmetic dentistry"); label each place by what it is.
const DENTAL = /dent|orthodont|endodont|periodont|smile/i;
const nicheOf = (tags, fallback) =>
  tags.amenity === 'dentist' || tags.healthcare === 'dentist' || DENTAL.test(tags.name) ? 'dental' : fallback || '';

const seenIds = new Set(existing.map(r => String(r.id)));
const seenDomains = new Set(existing.map(r => domainOf(r.website)).filter(Boolean));
const seenEmails = new Set(existing.map(r => String(r.email || '').toLowerCase()).filter(Boolean));
const now = new Date().toISOString();
const out = [];

// Overpass answers come in as text (one item per target) and are parsed here.
const elementsOf = (item) => {
  try { return JSON.parse(item.json.data).elements || []; } catch (e) { return []; }
};

$input.all().forEach((item, i) => {
  const t = targets[i] || {};
  for (const el of elementsOf(item)) {
    const tags = el.tags || {};
    if (!tags.name) continue;
    if (t.niche === 'med spa' && NOT_CLINIC.test(tags.name) && !CLINICISH.test(tags.name)) continue;
    const id = `osm_${el.type}_${el.id}`;
    const website = withScheme(tags.website || tags['contact:website'] || tags.url || '');
    const domain = domainOf(website);
    const email = String(tags.email || tags['contact:email'] || '').split(/[;,\s]/)[0].toLowerCase();
    if (!domain && !email) continue;
    if (domain && SKIP_DOMAINS.some(d => domain === d || domain.endsWith('.' + d))) continue;
    if (seenIds.has(id) || (domain && seenDomains.has(domain)) || (email && seenEmails.has(email))) continue;
    seenIds.add(id);
    if (domain) seenDomains.add(domain);
    if (email) seenEmails.add(email);

    const address = [
      [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' '),
      tags['addr:city'], tags['addr:postcode'],
    ].filter(Boolean).join(', ');

    out.push({
      json: {
        id,
        business: tags.name,
        niche: nicheOf(tags, t.niche),
        city: t.city || '',
        country: t.country || '',
        region: t.region || '',
        address,
        website,
        phone: tags.phone || tags['contact:phone'] || '',
        email,
        maps_url: `https://www.openstreetmap.org/${el.type}/${el.id}`,
        status: 'new',
        created_at: now,
        updated_at: now,
      },
    });
  }
});

return out;

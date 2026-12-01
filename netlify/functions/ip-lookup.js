// Netlify Function: server-side IP lookup for IPhub Lookup page.
// Browser -> same-origin /.netlify/functions/ip-lookup -> external IP services.
// Avoids browser-side CORS / ad-blocker / office-firewall problems.

function validIP(ip) {
  if (typeof ip !== 'string' || ip.length === 0 || ip.length > 45) return false;
  if (ip.includes(':')) return /^[0-9a-fA-F:.]+$/.test(ip) && ip.split(':').length >= 3;
  const p = ip.split('.');
  return p.length === 4 && p.every(x => /^\d{1,3}$/.test(x) && Number(x) <= 255);
}

async function getJSON(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 4500);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': 'CyberPortalHub-IPhub/1.0', 'Accept': 'application/json' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

const PROVIDERS = {
  'ipwho.is': {
    url: ip => 'https://ipwho.is/' + encodeURIComponent(ip),
    ok: d => d && d.success !== false
  },
  'ipapi.is': {
    url: ip => 'https://api.ipapi.is/?q=' + encodeURIComponent(ip),
    ok: d => d && !d.error && (d.location || d.asn || d.company)
  },
  'ipapi.co': {
    url: ip => 'https://ipapi.co/' + encodeURIComponent(ip) + '/json/',
    ok: d => d && !d.error
  },
  'geojs.io': {
    url: ip => 'https://get.geojs.io/v1/ip/geo/' + encodeURIComponent(ip) + '.json',
    ok: d => d && (d.country || d.organization_name)
  }
};

const ORDER = {
  lookup: ['ipwho.is', 'ipapi.is', 'ipapi.co', 'geojs.io'],
  detect: ['ipapi.is']
};

function reply(status, body) {
  return {
    statusCode: status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    body: JSON.stringify(body)
  };
}

exports.handler = async (event) => {
  const q = (event && event.queryStringParameters) || {};
  const ip = String(q.ip || '').trim();
  const mode = q.mode === 'detect' ? 'detect' : 'lookup';
  if (!validIP(ip)) return reply(400, { error: 'Invalid IP' });

  const errs = [];
  for (const name of ORDER[mode]) {
    const pv = PROVIDERS[name];
    try {
      const data = await getJSON(pv.url(ip));
      if (pv.ok(data)) return reply(200, { provider: name, mode, data });
      errs.push(name + ': no data');
    } catch (e) {
      errs.push(name + ': ' + ((e && e.message) || 'failed'));
    }
  }
  return reply(502, { error: 'All services failed (' + errs.join('; ') + ')' });
};

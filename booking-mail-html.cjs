const entities = {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'};
const escapeHtml = (value) => value.replace(/[&<>"']/g, (character) => entities[character]);

function bookingMailHtml(subject, text, id) {
  const [, role, event] = id.split('/');
  const [, action = '', pilot = '', reference = '', camper = '', ...details] = text.split('\n');
  const requestTitle = {guest:'Request received', host:'New booking request', support:'New booking request'};
  const title = event === 'requested' ? requestTitle[role] || subject : subject.replace(/^Stay Camped pilot · /, '').replace(/ \[(guest|host|support)\]$/, '');
  const portal = details.find((line) => /^https:\/\/(www\.)?staycamped\.com\/(guest|host)-portal\.html(?:#stay-[a-f0-9-]+)?$/.test(line));
  const items = details.filter((line) => line && !/^https?:\/\//i.test(line) && !line.startsWith('Questions?'));
  const rows = items.map((line) => {
    const total = line.startsWith('Rental and delivery total:');
    return '<tr><td style="padding:9px 0;border-bottom:1px solid #44403b;color:' +
      (total ? '#ffbf47;font-weight:bold' : '#f4f0eb') + '">' + escapeHtml(line) + '</td></tr>';
  }).join('');
  const button = portal ? '<p style="margin:28px 0"><a href="' + escapeHtml(portal) +
    '" style="display:inline-block;background:#ffbf47;color:#24190c;padding:14px 22px;text-decoration:none;border-radius:8px;font-weight:bold">' +
    (role === 'host' && event === 'requested' ? 'Review booking request' : 'View your stay') + '</a></p>' : '';
  return `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="dark"></head>
<body style="margin:0;background:#181716;color:#f4f0eb;font-family:Arial,sans-serif;line-height:1.5">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#181716"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background:#252321;border-radius:14px;border-top:4px solid #ffbf47">
<tr><td style="padding:26px 24px">
<img src="https://www.staycamped.com/logo.png" width="100" alt="Stay Camped" style="display:block;width:100px;height:auto">
<h1 style="color:#ffffff;font-size:30px;line-height:1.15;margin:20px 0 10px">${escapeHtml(title)}</h1>
<p style="margin:0 0 16px;color:#f4f0eb">${escapeHtml(action)}</p>
<p style="background:#3a3023;color:#ffdc9b;padding:10px 12px;border-radius:6px">${escapeHtml(pilot)}</p>
<h2 style="color:#ffffff;font-size:19px;margin:24px 0 6px">${escapeHtml(camper)}</h2>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0">${rows}</table>
${button}
<p style="font-size:13px;color:#d7cfc5">Need help? <a style="color:#ffbf47" href="mailto:support@staycamped.com">Contact Stay Camped support</a></p>
<p style="font-size:12px;overflow-wrap:anywhere;color:#d7cfc5">${escapeHtml(reference)}</p>
<p style="font-size:13px;color:#ffdc9b">Arrive. Relax. Stay Camped.</p>
</td></tr></table></td></tr></table></body></html>`;
}
module.exports = {bookingMailHtml};

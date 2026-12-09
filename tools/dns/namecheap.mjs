// Sets outlive.diy's mail records at Namecheap, so the sign-in codes the
// account service sends through Resend are signed for the domain. Namecheap's
// setHosts replaces every record at once, so this reads what is there, keeps
// everything it does not manage (the website's A and CNAME records), adds the
// mail records, switches mail to Custom MX (there are no mailboxes and no
// forwarding rules: outlive.diy receives no mail), and shows the plan first.
//
//   node --env-file=.env tools/dns/namecheap.mjs           (shows what it would set)
//   node --env-file=.env tools/dns/namecheap.mjs --apply   (sets it)
//
// Needs NAMECHEAP_API_USER and NAMECHEAP_API_KEY (Namecheap: Profile, Tools,
// Namecheap API Access, with this machine's public address whitelisted), and
// RESEND_DKIM, the DKIM value Resend gave for the domain. Keys are never printed.

const user = process.env.NAMECHEAP_API_USER
const key = process.env.NAMECHEAP_API_KEY
const dkim = process.env.RESEND_DKIM
const apply = process.argv.includes('--apply')
if (!user || !key || !dkim) {
  console.error('needs NAMECHEAP_API_USER, NAMECHEAP_API_KEY and RESEND_DKIM')
  process.exit(2)
}
const ip =
  process.env.NAMECHEAP_CLIENT_IP ?? (await (await fetch('https://api.ipify.org')).text()).trim()
const base = `https://api.namecheap.com/xml.response?ApiUser=${user}&ApiKey=${key}&UserName=${user}&ClientIp=${ip}`

/** The records signing and bouncing need, from Resend's domain page. */
const MAIL = [
  { name: 'resend._domainkey', type: 'TXT', address: dkim },
  { name: 'send', type: 'MX', address: 'feedback-smtp.us-east-1.amazonses.com.', mxPref: '10' },
  { name: 'send', type: 'TXT', address: 'v=spf1 include:amazonses.com ~all' },
  { name: 'rsend', type: 'CNAME', address: 'send.forge.rmta.net.' },
  // Nothing sends from the bare domain, and a message claiming to be from it
  // without outlive.diy's signature should not be delivered.
  { name: '@', type: 'TXT', address: 'v=spf1 -all' },
  { name: '_dmarc', type: 'TXT', address: 'v=DMARC1; p=quarantine; adkim=s; aspf=r' },
]

const managed = (host) => MAIL.some((mail) => mail.name === host.name && mail.type === host.type)

const current = await (
  await fetch(`${base}&Command=namecheap.domains.dns.getHosts&SLD=outlive&TLD=diy`)
).text()
if (!/Status="OK"/.test(current)) {
  console.error('Namecheap refused getHosts:', current.match(/<Error[^>]*>([^<]*)/)?.[1])
  process.exit(1)
}
const attr = (tag, name) => tag.match(new RegExp(`${name}="([^"]*)"`))?.[1] ?? ''
const kept = [...current.matchAll(/<host ([^/]*)\/>/g)]
  .map(([, tag]) => ({
    name: attr(tag, 'Name'),
    type: attr(tag, 'Type'),
    address: attr(tag, 'Address'),
    mxPref: attr(tag, 'MXPref'),
    ttl: attr(tag, 'TTL'),
  }))
  // Namecheap's own forwarding records go with forwarding.
  .filter((host) => !(host.type === 'TXT' && host.address.includes('efwd.registrar-servers.com')))
  .filter((host) => !managed(host))
const hosts = [...kept, ...MAIL]

console.log('Records after this change:')
for (const host of hosts)
  console.log(
    `  ${host.type.padEnd(5)} ${host.name.padEnd(18)} ${host.address.slice(0, 70)}${host.mxPref && host.type === 'MX' ? ` (${host.mxPref})` : ''}`
  )
if (
  !hosts.some((host) => host.name === '@' && host.type === 'A') ||
  !hosts.some((host) => host.name === 'www')
)
  throw new Error('The website records are missing from the plan; refusing to continue.')
if (!apply) {
  console.log('\nNothing changed. Run again with --apply to set these.')
  process.exit(0)
}

const params = new URLSearchParams({ SLD: 'outlive', TLD: 'diy', EmailType: 'MX' })
hosts.forEach((host, index) => {
  const n = index + 1
  params.set(`HostName${n}`, host.name)
  params.set(`RecordType${n}`, host.type)
  params.set(`Address${n}`, host.address)
  params.set(`TTL${n}`, host.ttl || '1799')
  if (host.type === 'MX') params.set(`MXPref${n}`, host.mxPref || '10')
})
const set = await (
  await fetch(`${base}&Command=namecheap.domains.dns.setHosts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params,
  })
).text()
if (!/IsSuccess="true"/.test(set)) {
  console.error('Namecheap refused setHosts:', set.match(/<Error[^>]*>([^<]*)/)?.[1])
  process.exit(1)
}
console.log(
  '\nSet. Resend checks the records itself; DNS can take a few minutes to answer everywhere.'
)

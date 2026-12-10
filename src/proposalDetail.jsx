import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { C, api, fmt, short, useApi } from './lib.js';
import { Copy, Load } from './ui.jsx';
import { valoperToAccount } from './pages.jsx';

const to = path => '/' + C.id + path;

const VOTE_CHOICES = [
  { option: 1, label: 'Yes' },
  { option: 2, label: 'Abstain' },
  { option: 3, label: 'No' },
  { option: 4, label: 'No with veto' },
];

const VOTE_NAMES = {
  VOTE_OPTION_YES: 'YES',
  VOTE_OPTION_ABSTAIN: 'ABSTAIN',
  VOTE_OPTION_NO: 'NO',
  VOTE_OPTION_NO_WITH_VETO: 'NO WITH VETO',
  1: 'YES',
  2: 'ABSTAIN',
  3: 'NO',
  4: 'NO WITH VETO',
};

const MODULE_PARAMS = {
  'cosmos.slashing': '/cosmos/slashing/v1beta1/params',
  'cosmos.staking': '/cosmos/staking/v1beta1/params',
  'cosmos.mint': '/cosmos/mint/v1beta1/params',
  'cosmos.distribution': '/cosmos/distribution/v1beta1/params',
  'cosmos.bank': '/cosmos/bank/v1beta1/params',
  'cosmos.auth': '/cosmos/auth/v1beta1/params',
  'cosmos.crisis': '/cosmos/crisis/v1beta1/params',
  'cosmos.consensus': '/cosmos/consensus/v1/params',
};

const STATUS_TEXT = {
  Voting: 'Voting period',
  Deposit: 'Deposit period',
  Passed: 'Passed',
  Rejected: 'Rejected',
};

function labelize(key) {
  return String(key).replace(/_/g, ' ').replace(/\b[a-z]/g, char => char.toUpperCase());
}

function isScalar(value) {
  return value == null || ['string', 'number', 'boolean'].includes(typeof value);
}

function isFlatRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Object.values(value).every(isScalar);
}

function validChainTime(value) {
  const date = new Date(value || '');
  if (!Number.isFinite(date.getTime()) || date.getUTCFullYear() < 1972) return null;
  return date;
}

function formatUtcMinute(date) {
  const pad = number => String(number).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

function relativePhrase(date, now) {
  const delta = date.getTime() - now;
  const future = delta > 0;
  const abs = Math.abs(delta);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (abs < 45_000) return future ? 'in a few seconds' : 'just now';
  if (abs < 90_000) return future ? 'in a minute' : 'a minute ago';
  if (abs < 45 * minute) {
    const count = Math.round(abs / minute);
    return future ? `in ${count} minutes` : `${count} minutes ago`;
  }
  if (abs < 90 * minute) return future ? 'in an hour' : 'an hour ago';
  if (abs < 22 * hour) {
    const count = Math.round(abs / hour);
    return future ? `in ${count} hours` : `${count} hours ago`;
  }
  if (abs < 36 * hour) return future ? 'in a day' : 'a day ago';
  const count = Math.round(abs / day);
  return future ? `in ${count} days` : `${count} days ago`;
}

function formatRemaining(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const unit = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
  return [unit(days, 'day'), unit(hours, 'hour'), unit(minutes, 'minute'), unit(seconds, 'second')].join(' ');
}

function formatPctNumber(pct) {
  const fixed = pct.toFixed(2);
  return fixed.endsWith('.00') ? `${fixed.slice(0, -3)}%` : `${fixed}%`;
}

function voteLabel(option) {
  const named = VOTE_NAMES[option] || VOTE_NAMES[String(option)];
  if (named) return named;
  return String(option || 'VOTE').replace(/^VOTE_OPTION_/, '').replace(/_/g, ' ');
}

function weightToPct(weight) {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(String(weight || '0'));
  if (!match) return '0%';
  const fraction = (match[2] || '').slice(0, 6).padEnd(6, '0');
  const micro = BigInt(match[1]) * 1_000_000n + BigInt(fraction);
  const hundredths = (micro * 10_000n) / 1_000_000n;
  const whole = hundredths / 100n;
  const decimals = hundredths % 100n;
  if (decimals === 0n) return `${whole}%`;
  return `${whole}.${String(decimals).padStart(2, '0')}%`;
}

function formatCoin(coin) {
  if (!coin) return '—';
  if (coin.denom === C.denom) {
    try {
      return `${fmt(coin.amount || '0')} ${C.display}`;
    } catch {
      return `${coin.amount || '0'} ${C.display}`;
    }
  }
  return `${coin.amount || '0'} ${coin.denom || ''}`.trim();
}

function formatDeposit(coins) {
  if (!Array.isArray(coins) || coins.length === 0) return '—';
  return coins.map(formatCoin).join(', ');
}

function accountPattern() {
  const prefix = String(C.prefix || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${prefix}1[a-z0-9]{10,}$`);
}

function proposalMessages(proposal) {
  if (Array.isArray(proposal.messages) && proposal.messages.length) return proposal.messages;
  if (proposal.content && typeof proposal.content === 'object') return [proposal.content];
  return [];
}

function statusFromRaw(rawStatus) {
  const raw = String(rawStatus || '');
  if (raw.includes('VOTING')) return 'Voting';
  if (raw.includes('PASSED')) return 'Passed';
  if (raw.includes('REJECTED') || raw.includes('FAILED')) return 'Rejected';
  if (raw.includes('DEPOSIT')) return 'Deposit';
  return 'Other';
}

async function fetchProposal(id) {
  try {
    const response = await api(`/cosmos/gov/v1/proposals/${id}`);
    if (response?.proposal) return { govVersion: 'v1', proposal: response.proposal };
  } catch (error) {
    const missing = error instanceof Error && /^404(?:\s|$)/.test(error.message);
    if (!missing) throw error;
  }
  try {
    const response = await api(`/cosmos/gov/v1beta1/proposals/${id}`);
    if (response?.proposal) return { govVersion: 'v1beta1', proposal: response.proposal };
  } catch (error) {
    const missing = error instanceof Error && /^404(?:\s|$)/.test(error.message);
    if (missing) throw new Error(`Proposal #${id} was not found`);
    throw error;
  }
  throw new Error(`Proposal #${id} was not found`);
}

async function fetchAllVotes(govVersion, id) {
  const votes = [];
  let key = '';
  for (let page = 0; page < 20; page += 1) {
    const path = `/cosmos/gov/${govVersion}/proposals/${id}/votes?pagination.limit=100${key ? `&pagination.key=${encodeURIComponent(key)}` : ''}`;
    const response = await api(path);
    if (Array.isArray(response.votes)) votes.push(...response.votes);
    if (!response.pagination?.next_key) break;
    key = response.pagination.next_key;
  }
  return votes;
}

async function currentModuleParams(typeUrl) {
  const match = /^\/([a-z0-9]+)\.([a-z0-9]+)\./.exec(String(typeUrl || ''));
  if (!match) return null;
  const key = `${match[1]}.${match[2]}`;
  if (key === 'cosmos.gov') {
    const paths = [
      '/cosmos/gov/v1/params/voting',
      '/cosmos/gov/v1/params/deposit',
      '/cosmos/gov/v1/params/tallying',
    ];
    const parts = await Promise.all(paths.map(path => api(path).catch(() => null)));
    const merged = {};
    for (const part of parts) {
      if (!part || typeof part !== 'object') continue;
      Object.assign(merged, part.voting_params, part.deposit_params, part.tally_params, part.params);
    }
    return Object.keys(merged).length ? merged : null;
  }
  const path = MODULE_PARAMS[key];
  if (!path) return null;
  try {
    const response = await api(path);
    return response?.params || null;
  } catch {
    return null;
  }
}

function alignedCurrent(current, proposed) {
  if (!current || !proposed) return null;
  const aligned = {};
  let found = false;
  for (const key of Object.keys(proposed)) {
    if (Object.prototype.hasOwnProperty.call(current, key)) {
      aligned[key] = current[key];
      found = true;
    } else {
      aligned[key] = null;
    }
  }
  return found ? aligned : null;
}

async function loadValidators() {
  const statuses = ['BOND_STATUS_BONDED', 'BOND_STATUS_UNBONDING', 'BOND_STATUS_UNBONDED'];
  const responses = await Promise.all(statuses.map(status =>
    api(`/cosmos/staking/v1beta1/validators?status=${status}&pagination.limit=300`).catch(() => ({ validators: [] })),
  ));
  return responses.flatMap(response => response.validators || []);
}

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function inlineNodes(text, keyBase) {
  const nodes = [];
  const pattern = /(\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\))/g;
  let last = 0;
  let match;
  let index = 0;
  while ((match = pattern.exec(text))) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const key = `${keyBase}-${index}`;
    if (match[2] != null) nodes.push(<strong key={key}>{inlineNodes(match[2], key)}</strong>);
    else if (match[3] != null) nodes.push(<code key={key}>{match[3]}</code>);
    else {
      nodes.push(
        <a key={key} href={match[5]} target="_blank" rel="noopener noreferrer">{match[4]}</a>,
      );
    }
    last = match.index + match[0].length;
    index += 1;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function Markdown({ text }) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let paragraph = [];
  const flush = () => {
    if (!paragraph.length) return;
    blocks.push({ type: 'p', text: paragraph.join(' ') });
    paragraph = [];
  };
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const heading = /^(#{1,4})\s+(.+?)\s*$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ type: 'h', level: heading[1].length, text: heading[2] });
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      flush();
      const items = [];
      while (index < lines.length && /^\s*[-*]\s+/.test(lines[index])) {
        items.push(lines[index].replace(/^\s*[-*]\s+/, ''));
        index += 1;
      }
      index -= 1;
      blocks.push({ type: 'ul', items });
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    paragraph.push(line.trim());
  }
  flush();
  if (!blocks.length) return <p className="muted">No description available.</p>;
  return (
    <div className="gov-md">
      {blocks.map((block, index) => {
        if (block.type === 'h') {
          const Tag = block.level <= 2 ? 'h3' : 'h4';
          const id = block.text.replace(/[`*]/g, '').trim();
          return <Tag id={id || undefined} key={index}>{inlineNodes(block.text, `h${index}`)}</Tag>;
        }
        if (block.type === 'ul') {
          return (
            <ul key={index}>
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>{inlineNodes(item, `l${index}-${itemIndex}`)}</li>
              ))}
            </ul>
          );
        }
        return <p key={index}>{inlineNodes(block.text, `p${index}`)}</p>;
      })}
    </div>
  );
}

function FieldValue({ value }) {
  if (value == null || value === '') return <span className="muted">—</span>;
  if (typeof value === 'string') {
    if (accountPattern().test(value)) {
      return (
        <>
          <Link className="mono" to={to('/account/' + value)}>{value}</Link>
          <Copy text={value} />
        </>
      );
    }
    return <span className="mono">{value}</span>;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return <span className="mono">{String(value)}</span>;
  if (Array.isArray(value) && value.every(item => item && typeof item === 'object' && 'denom' in item && 'amount' in item)) {
    return <span className="mono">{value.map(formatCoin).join(', ') || '—'}</span>;
  }
  if (Array.isArray(value) && value.every(item => item && typeof item === 'object' && ('subspace' in item || 'key' in item))) {
    return (
      <div className="gov-param-scroll">
        <table className="gov-param-table">
          <thead>
            <tr><th>Subspace</th><th>Key</th><th>Value</th></tr>
          </thead>
          <tbody>
            {value.map((item, index) => (
              <tr key={`${item.subspace || ''}-${item.key || index}`}>
                <td className="mono">{item.subspace || '—'}</td>
                <td className="mono">{item.key || '—'}</td>
                <td className="mono">{typeof item.value === 'string' ? item.value : JSON.stringify(item.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return <span className="mono">{JSON.stringify(value)}</span>;
}

function ParamTable({ record }) {
  const keys = Object.keys(record || {});
  if (!keys.length) return null;
  return (
    <div className="gov-param-scroll">
      <table className="gov-param-table">
        <thead>
          <tr>{keys.map(key => <th key={key}>{labelize(key)}</th>)}</tr>
        </thead>
        <tbody>
          <tr>
            {keys.map(key => (
              <td key={key}>{record[key] == null || record[key] === '' ? '—' : <FieldValue value={record[key]} />}</td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function TallyMeter({ label, text, width, color, empty }) {
  return (
    <div className="gov-meter">
      <span className="gov-meter-name">{label}</span>
      <div className="gov-meter-track" role="img" aria-label={`${label} ${text}`}>
        {!empty && <i style={{ width: `${Math.max(0, Math.min(100, width))}%`, background: color }} />}
        <span className="gov-meter-label">{text}</span>
      </div>
    </div>
  );
}

function TimelineRow({ dot, children, when, now }) {
  return (
    <li>
      <span className={`gov-tl-dot ${dot}`} />
      <div>{children}</div>
      <span className="gov-tl-rel">{when ? relativePhrase(when, now) : ''}</span>
    </li>
  );
}

export function ProposalDetail() {
  const { chain, id } = useParams();
  const [tick, setTick] = useState(0);
  const [panel, setPanel] = useState(null);
  const [depositAmount, setDepositAmount] = useState('1');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const now = useNow();

  const state = useApi(async () => {
    if (!/^[1-9]\d*$/.test(id || '')) throw new Error('Invalid proposal id');
    const { govVersion, proposal } = await fetchProposal(id);
    const rawStatus = String(proposal.status || '');
    const status = statusFromRaw(rawStatus);
    const summary = String(proposal.summary || proposal.content?.description || '');
    const title = String(proposal.title || proposal.content?.title || `Proposal #${id}`);

    let tally = proposal.final_tally_result || {};
    let tallyError = null;
    try {
      const tallyResponse = await api(`/cosmos/gov/${govVersion}/proposals/${id}/tally`);
      const live = tallyResponse.tally || tallyResponse.tally_result;
      if (!live) throw new Error('Governance tally response did not include tally data');
      tally = live;
    } catch (error) {
      tallyError = error instanceof Error ? error.message : String(error);
    }

    const yes = BigInt(tally.yes_count ?? tally.yes ?? 0);
    const no = BigInt(tally.no_count ?? tally.no ?? 0);
    const veto = BigInt(tally.no_with_veto_count ?? tally.no_with_veto ?? 0);
    const abstain = BigInt(tally.abstain_count ?? tally.abstain ?? 0);
    const totalVotes = yes + no + veto + abstain;
    const share = value => (totalVotes > 0n ? Number((value * 10000n) / totalVotes) / 100 : 0);

    let bondedTokens = null;
    let poolError = null;
    try {
      const pool = await api('/cosmos/staking/v1beta1/pool');
      if (pool?.pool?.bonded_tokens == null) throw new Error('Staking pool response did not include bonded_tokens');
      bondedTokens = BigInt(pool.pool.bonded_tokens);
    } catch (error) {
      poolError = error instanceof Error ? error.message : String(error);
    }

    const messages = proposalMessages(proposal);
    const paramCache = new Map();
    const messageBlocks = [];
    for (const message of messages) {
      const typeUrl = String(message['@type'] || '');
      let current = null;
      if (isFlatRecord(message.params)) {
        if (!paramCache.has(typeUrl)) paramCache.set(typeUrl, await currentModuleParams(typeUrl));
        current = alignedCurrent(paramCache.get(typeUrl), message.params);
      }
      messageBlocks.push({ message, current });
    }

    let votes = [];
    let votesError = null;
    try {
      const [rawVotes, validators] = await Promise.all([
        fetchAllVotes(govVersion, id),
        loadValidators(),
      ]);
      const byAccount = new Map();
      for (const validator of validators) {
        const operator = validator.operator_address;
        if (!operator) continue;
        const account = valoperToAccount(operator, C.prefix);
        if (!account || byAccount.has(account)) continue;
        byAccount.set(account, {
          moniker: validator.description?.moniker || short(account, 8),
          operator,
        });
      }
      votes = rawVotes.map(vote => {
        const voter = String(vote.voter || '');
        const known = byAccount.get(voter);
        const options = Array.isArray(vote.options) && vote.options.length
          ? vote.options
          : (vote.option ? [{ option: vote.option, weight: '1.000000000000000000' }] : []);
        return {
          voter,
          moniker: known?.moniker || (voter ? short(voter, 8) : 'Unknown'),
          operator: known?.operator || '',
          choice: options.map(option => `${voteLabel(option.option)}:${weightToPct(option.weight)}`).join('  ') || '—',
        };
      }).reverse();
    } catch (error) {
      votesError = error instanceof Error ? error.message : String(error);
    }

    return {
      id,
      govVersion,
      title,
      summary,
      status,
      statusCode: rawStatus.replace(/^PROPOSAL_STATUS_/, '') || 'UNKNOWN',
      expedited: Boolean(proposal.expedited),
      failedReason: String(proposal.failed_reason || ''),
      proposer: String(proposal.proposer || ''),
      totalDeposit: proposal.total_deposit,
      submitTime: proposal.submit_time,
      depositEndTime: proposal.deposit_end_time,
      votingStartTime: proposal.voting_start_time,
      votingEndTime: proposal.voting_end_time,
      messageBlocks,
      yes,
      no,
      veto,
      abstain,
      totalVotes,
      yesPct: share(yes),
      noPct: share(no),
      vetoPct: share(veto),
      abstainPct: share(abstain),
      bondedTokens,
      poolError,
      tallyError,
      votes,
      votesError,
    };
  }, [chain, id, tick]);

  const handleVote = async option => {
    setBusy(true);
    setNotice(null);
    try {
      const { sendVoteTx } = await import('./govTx.js');
      const txHash = await sendVoteTx({
        proposalId: id,
        option,
        govVersion: state.data?.govVersion || 'v1',
      });
      setNotice({ ok: true, text: `Vote submitted. Tx: ${short(txHash, 10)}` });
      setPanel(null);
      setTick(value => value + 1);
    } catch (error) {
      setNotice({ ok: false, text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };

  const handleDeposit = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const { sendDepositTx } = await import('./govTx.js');
      const txHash = await sendDepositTx({
        proposalId: id,
        amount: depositAmount,
        govVersion: state.data?.govVersion || 'v1',
      });
      setNotice({ ok: true, text: `Deposit submitted. Tx: ${short(txHash, 10)}` });
      setPanel(null);
      setTick(value => value + 1);
    } catch (error) {
      setNotice({ ok: false, text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Load s={state}>{data => {
      const votingStarted = validChainTime(data.votingStartTime);
      const votingEnds = validChainTime(data.votingEndTime);
      const submitted = validChainTime(data.submitTime);
      const depositEnds = validChainTime(data.depositEndTime);
      const showCountdown = data.status === 'Voting' && votingEnds && votingEnds.getTime() > now;
      const turnout = data.bondedTokens != null && data.bondedTokens > 0n
        ? Number((data.totalVotes * 10000n) / data.bondedTokens) / 100
        : null;
      const canVote = data.status === 'Voting';
      const canDeposit = data.status === 'Voting' || data.status === 'Deposit';

      return (
        <div className="gov-detail">
          <div className="gov-detail-crumb">
            <div className="crumbs">
              <Link to={to('/governance')}>Governance</Link>
              <span> / #{data.id}</span>
            </div>
            <button className="stake-btn ghost" type="button" onClick={() => setTick(value => value + 1)}>Refresh</button>
          </div>

          <section className="card gov-detail-block">
            <div className="gov-detail-title">
              <h2>{data.id}. {data.title}</h2>
              <div className="gov-badges">
                {data.expedited && <span className="gov-type">Expedited</span>}
                <span className={`gov-status gov-status-${data.status.toLowerCase()}`}>{data.statusCode}</span>
              </div>
            </div>
            {data.failedReason && <p className="gov-warning">{data.failedReason}</p>}
          </section>

          <section className="card gov-detail-block">
            <div className="gov-msg">
              {data.messageBlocks.length === 0 && (
                <p className="muted" style={{ margin: 0 }}>Text proposal. The full text is in the summary below.</p>
              )}
              {data.messageBlocks.map((entry, index) => {
                const message = entry.message || {};
                const flatParams = isFlatRecord(message.params) ? message.params : null;
                return (
                  <div className="gov-message" key={`${message['@type'] || 'message'}-${index}`}>
                    <div className="gov-msg-row">
                      <div className="gov-msg-k">@Type</div>
                      <div className="gov-msg-v"><span className="mono">{message['@type'] || '—'}</span></div>
                    </div>
                    {Object.entries(message).map(([key, value]) => {
                      if (key === '@type') return null;
                      if (key === 'params' && flatParams) return null;
                      if (key === 'description' && value === data.summary) return null;
                      if (key === 'title' && value === data.title) return null;
                      return (
                        <div className="gov-msg-row" key={key}>
                          <div className="gov-msg-k">{labelize(key)}</div>
                          <div className="gov-msg-v"><FieldValue value={value} /></div>
                        </div>
                      );
                    })}
                    {flatParams && (
                      <div className="gov-msg-row">
                        <div className="gov-msg-k">Params</div>
                        <div className="gov-msg-v"><ParamTable record={flatParams} /></div>
                      </div>
                    )}
                    {entry.current && (
                      <div className="gov-msg-row">
                        <div className="gov-msg-k">Current</div>
                        <div className="gov-msg-v"><ParamTable record={entry.current} /></div>
                      </div>
                    )}
                  </div>
                );
              })}
              <div className="gov-msg-row">
                <div className="gov-msg-k">Proposer</div>
                <div className="gov-msg-v">{data.proposer ? <FieldValue value={data.proposer} /> : <span className="muted">—</span>}</div>
              </div>
              <div className="gov-msg-row">
                <div className="gov-msg-k">Total deposit</div>
                <div className="gov-msg-v"><span className="mono">{formatDeposit(data.totalDeposit)}</span></div>
              </div>
            </div>
          </section>

          <section className="card gov-detail-block">
            <Markdown text={data.summary} />
          </section>

          <section className="card gov-detail-block">
            <h3>Tally</h3>
            <TallyMeter
              label="Turnout"
              text={turnout == null ? '—' : formatPctNumber(turnout)}
              width={turnout || 0}
              color="#38bdf8"
              empty={turnout == null}
            />
            <TallyMeter label="Yes" text={data.yes === 0n ? '—' : formatPctNumber(data.yesPct)} width={data.yesPct} color="#34d399" empty={data.yes === 0n} />
            <TallyMeter label="No" text={data.no === 0n ? '—' : formatPctNumber(data.noPct)} width={data.noPct} color="#f87171" empty={data.no === 0n} />
            <TallyMeter label="No With Veto" text={data.veto === 0n ? '—' : formatPctNumber(data.vetoPct)} width={data.vetoPct} color="#a78bfa" empty={data.veto === 0n} />
            <TallyMeter label="Abstain" text={data.abstain === 0n ? '—' : formatPctNumber(data.abstainPct)} width={data.abstainPct} color="#94a3b8" empty={data.abstain === 0n} />
            {data.poolError && <p className="gov-tally-error">Bonded stake could not be loaded, so turnout is hidden. {data.poolError}</p>}
            {data.tallyError && <p className="gov-tally-error">Live tally unavailable: {data.tallyError}</p>}

            <div className="gov-detail-actions">
              <button
                type="button"
                className="stake-btn"
                disabled={busy || !canVote}
                title={canVote ? 'Vote on this proposal' : 'Voting is not open'}
                onClick={() => setPanel(current => current === 'vote' ? null : 'vote')}
              >
                Vote
              </button>
              <button
                type="button"
                className="stake-btn"
                disabled={busy || !canDeposit}
                title={canDeposit ? 'Add a deposit' : 'Deposits are not open'}
                onClick={() => setPanel(current => current === 'deposit' ? null : 'deposit')}
              >
                Deposit
              </button>
            </div>
            {panel === 'vote' && canVote && (
              <div className="gov-vote-actions">
                {VOTE_CHOICES.map(vote => (
                  <button key={vote.option} type="button" className="stake-btn ghost" disabled={busy} onClick={() => handleVote(vote.option)}>
                    {busy ? 'Signing…' : vote.label}
                  </button>
                ))}
              </div>
            )}
            {panel === 'deposit' && canDeposit && (
              <div className="gov-deposit-form">
                <label>
                  Amount ({C.display})
                  <input
                    className="gov-search"
                    value={depositAmount}
                    onChange={event => setDepositAmount(event.target.value)}
                    inputMode="decimal"
                    aria-label={`Deposit amount in ${C.display}`}
                  />
                </label>
                <button type="button" className="stake-btn" disabled={busy} onClick={handleDeposit}>
                  {busy ? 'Signing…' : 'Confirm deposit'}
                </button>
              </div>
            )}
            {notice && (
              <p className={notice.ok ? 'pill ok' : 'pill bad'} style={{ display: 'inline-block', marginTop: 14 }}>
                {notice.text}
              </p>
            )}
          </section>

          <section className="card gov-detail-block">
            <h3>Timeline</h3>
            <ul className="gov-timeline">
              {submitted && (
                <TimelineRow dot="gov-tl-submit" when={submitted} now={now}>
                  <b>Submitted at:</b> {formatUtcMinute(submitted)}
                </TimelineRow>
              )}
              {votingStarted && (
                <TimelineRow dot="gov-tl-deposit" when={votingStarted} now={now}>
                  <b>Deposited at:</b> {formatUtcMinute(votingStarted)}
                </TimelineRow>
              )}
              {!votingStarted && depositEnds && (
                <TimelineRow dot="gov-tl-deposit" when={depositEnds} now={now}>
                  <b>Deposit ends:</b> {formatUtcMinute(depositEnds)}
                </TimelineRow>
              )}
              {votingStarted && (
                <TimelineRow dot="gov-tl-vote" when={votingStarted} now={now}>
                  <b>Voting start from</b> {formatUtcMinute(votingStarted)}
                </TimelineRow>
              )}
              {showCountdown && (
                <TimelineRow dot="gov-tl-live" now={now}>
                  <b className="gov-tl-count">{formatRemaining(votingEnds.getTime() - now)}</b>
                </TimelineRow>
              )}
              {votingEnds && votingStarted && (
                <TimelineRow dot="gov-tl-end" when={votingEnds} now={now}>
                  <b>Voting end</b> {formatUtcMinute(votingEnds)}
                </TimelineRow>
              )}
              <TimelineRow dot="gov-tl-status" now={now}>
                <span>Current Status: {STATUS_TEXT[data.status] || data.status}</span>
              </TimelineRow>
            </ul>
          </section>

          <section className="card gov-detail-block">
            <h3>Votes</h3>
            {data.votesError && <p className="gov-tally-error">{data.votesError}</p>}
            {data.votes.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>No votes yet.</p>
            ) : (
              <div className="gov-vote-list">
                {data.votes.map((vote, index) => (
                  <div className="gov-vote-row" key={`${vote.voter}-${index}`}>
                    {vote.operator ? (
                      <Link to={to('/validators/' + vote.operator)}>{vote.moniker}</Link>
                    ) : vote.voter ? (
                      <Link to={to('/account/' + vote.voter)}>{vote.moniker}</Link>
                    ) : (
                      <span>{vote.moniker}</span>
                    )}
                    <b>{vote.choice}</b>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      );
    }}</Load>
  );
}

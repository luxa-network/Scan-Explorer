import { broadcastWalletTx } from './signingClient.js';
import { C } from './lib.js';

const VOTE_TYPE_URLS = {
  v1: '/cosmos.gov.v1.MsgVote',
  v1beta1: '/cosmos.gov.v1beta1.MsgVote',
};

function toBaseUnits(amountStr, decimals = 6) {
  const clean = String(amountStr ?? '').trim();
  if (!clean) return 0n;
  if (!/^\d+(?:\.\d+)?$/.test(clean)) throw new Error('Invalid deposit amount');
  const [whole, frac = ''] = clean.split('.');
  const padded = (frac + '0'.repeat(decimals)).slice(0, decimals);
  return BigInt(whole) * (10n ** BigInt(decimals)) + BigInt(padded || '0');
}

// Cosmos SDK VoteOption: 1 = yes, 2 = abstain, 3 = no, 4 = no with veto.
export async function sendVoteTx({ proposalId, option, govVersion = 'v1' }) {
  const id = String(proposalId);
  if (!/^[1-9]\d*$/.test(id)) throw new Error('Invalid proposal ID');
  if (![1, 2, 3, 4].includes(option)) throw new Error('Invalid vote option');
  const typeUrl = VOTE_TYPE_URLS[govVersion];
  if (!typeUrl) throw new Error('Unsupported governance API version');

  return broadcastWalletTx({
    memo: 'Voted via Scan Explorer',
    injectiveMessage: 'Injective uses ethsecp256k1 signing; vote via Keplr Governance.',
    buildMessages: voter => [{
      typeUrl,
      value: { proposalId: BigInt(id), voter, option },
    }],
  });
}

export async function sendSubmitProposalTx({ title, summary, initialDeposit = '0', govVersion = 'v1' }) {
  const cleanTitle = String(title || '').trim();
  const cleanSummary = String(summary || '').trim();
  if (cleanTitle.length < 3) throw new Error('Proposal title must be at least 3 characters.');
  if (cleanSummary.length < 10) throw new Error('Proposal description must be at least 10 characters.');

  const depositUnits = toBaseUnits(initialDeposit, C.decimals ?? 6);
  const initialDepositCoins = depositUnits > 0n ? [{ denom: C.denom, amount: depositUnits.toString() }] : [];

  return broadcastWalletTx({
    memo: 'Submitted via Scan Explorer',
    injectiveMessage: 'Injective uses ethsecp256k1 signing; submit proposals via Keplr Governance.',
    buildMessages: proposer => [govVersion === 'v1beta1'
      ? {
          typeUrl: '/cosmos.gov.v1beta1.MsgSubmitProposal',
          value: {
            content: {
              typeUrl: '/cosmos.gov.v1beta1.TextProposal',
              value: new TextEncoder().encode(JSON.stringify({ title: cleanTitle, description: cleanSummary })),
            },
            initialDeposit: initialDepositCoins,
            proposer,
          },
        }
      : {
          typeUrl: '/cosmos.gov.v1.MsgSubmitProposal',
          value: {
            messages: [],
            initialDeposit: initialDepositCoins,
            proposer,
            metadata: '',
            title: cleanTitle,
            summary: cleanSummary,
            expedited: false,
          },
        }],
  });
}

export async function sendDepositTx({ proposalId, amount, govVersion = 'v1' }) {
  const id = String(proposalId);
  if (!/^[1-9]\d*$/.test(id)) throw new Error('Invalid proposal ID');
  const depositUnits = toBaseUnits(amount, C.decimals ?? 6);
  if (depositUnits <= 0n) throw new Error('Deposit amount must be greater than zero');
  const typeUrl = govVersion === 'v1beta1'
    ? '/cosmos.gov.v1beta1.MsgDeposit'
    : govVersion === 'v1'
      ? '/cosmos.gov.v1.MsgDeposit'
      : '';
  if (!typeUrl) throw new Error('Unsupported governance API version');

  return broadcastWalletTx({
    memo: 'Deposited via Scan Explorer',
    injectiveMessage: 'Injective uses ethsecp256k1 signing; deposit via Keplr Governance.',
    buildMessages: depositor => [{
      typeUrl,
      value: {
        proposalId: BigInt(id),
        depositor,
        amount: [{ denom: C.denom, amount: depositUnits.toString() }],
      },
    }],
  });
}

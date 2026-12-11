import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Droplets, ExternalLink, Wallet } from 'lucide-react';
import { useKeplr } from '../keplr.jsx';
import { fetchWithFallback } from '../lib.js';

const FAUCET_API = import.meta.env.VITE_FAUCET_API || 'https://faucet.luxaecosystem.xyz/api/faucet/provider';
const FAUCET_POOL_ADDR = 'cosmos12xacdgeg0futlfywwv265e0mpx8e8mmagz8g42';
const CLAIM_AMOUNT = '0.1 ATOM (100,000 uatom)';

export default function FaucetPage({ chain }) {
  const { acct, setPicker } = useKeplr();
  const [address, setAddress] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [poolBalance, setPoolBalance] = useState(null);
  const [poolError, setPoolError] = useState('');

  const isSupported = chain?.chainId === 'provider';

  useEffect(() => {
    setAddress(acct?.address?.startsWith(`${chain.prefix}1`) ? acct.address : '');
  }, [acct?.address, chain.prefix]);

  useEffect(() => {
    if (!isSupported) return undefined;
    const controller = new AbortController();
    setPoolBalance(null);
    setPoolError('');

    fetchWithFallback(chain, 'lcd', `/cosmos/bank/v1beta1/balances/${FAUCET_POOL_ADDR}`, {
      signal: controller.signal,
    })
      .then(async response => {
        if (!response.ok) throw new Error(`LCD request failed (HTTP ${response.status}).`);
        return response.json();
      })
      .then(data => {
        if (controller.signal.aborted) return;
        const balance = data?.balances?.find(item => item.denom === chain.denom);
        const atoms = balance ? Number(balance.amount) / 10 ** chain.decimals : 0;
        if (!Number.isFinite(atoms)) throw new Error('The faucet balance is invalid.');
        setPoolBalance(`${atoms.toFixed(2)} ${chain.display}`);
      })
      .catch(fetchError => {
        if (fetchError.name !== 'AbortError' && !controller.signal.aborted) {
          setPoolError(`Unable to load faucet balance: ${fetchError.message || 'unknown error'}`);
        }
      });

    return () => controller.abort();
  }, [chain, chain.id, chain.decimals, chain.denom, chain.display, isSupported, result]);

  async function handleClaim(event) {
    event.preventDefault();
    setError('');
    setResult(null);

    const target = address.trim();
    if (!isSupported) {
      setError('The faucet is available only on Cosmos Provider Testnet.');
      return;
    }
    if (!target.startsWith(`${chain.prefix}1`)) {
      setError(`Enter a valid address with the ${chain.prefix}1... prefix.`);
      return;
    }

    setLoading(true);
    try {
      const response = await fetch(FAUCET_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: target }),
      });
      let data;
      try {
        data = await response.json();
      } catch {
        throw new Error(`The faucet returned an invalid response (HTTP ${response.status}).`);
      }
      if (!response.ok) {
        const detail = typeof data?.detail === 'string' ? ` Dettaglio: ${data.detail}` : '';
        throw new Error(`Faucet request failed (HTTP ${response.status}).${detail}`);
      }

      let txHash = data?.txhash || '';
      if (!txHash && data?.tx) {
        try {
          const transaction = typeof data.tx === 'string' ? JSON.parse(data.tx) : data.tx;
          txHash = transaction?.txhash || '';
        } catch {
          txHash = '';
        }
      }

      const txHashValue = typeof txHash === 'string' && /^[\da-f]{64}$/i.test(txHash)
        ? txHash.toUpperCase()
        : '';
      setResult({
        address: typeof data?.address === 'string' ? data.address : target,
        amount: data?.amount == null ? CLAIM_AMOUNT : String(data.amount),
        chainId: typeof data?.chain_id === 'string' ? data.chain_id : chain.chainId,
        txHash: txHashValue,
      });
      setAddress('');
    } catch (requestError) {
      setError(requestError.message || 'Unable to contact the faucet server.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="faucet-wrap">
      <div className="faucet-card">
        <div className="faucet-head">
          <span className="faucet-logo-mark" aria-label={`${chain.display} testnet`}>
            <img src="/logos/cosmoshub.png" alt={`${chain.display} logo`} />
            <span className="faucet-logo-status" title="Testnet" />
          </span>
          <div>
            <span className="faucet-tag">Cosmos ICS Testnet · provider</span>
            <h2>Provider Testnet Faucet</h2>
            <p className="muted">
              Request <strong>0.1 ATOM (100,000 uatom)</strong> to test validators and consumer chains in the LUXA ecosystem.
            </p>
          </div>
        </div>

        <div className="faucet-network-legend">
          <strong>Network status</strong>
          <p>
            <span className="faucet-legend-dot is-testnet" aria-hidden="true" />
            <span><b>Yellow circle (Testnet):</b> indicates the provider test network. Distributed tokens are for testing only and cannot be transferred to the live network.</span>
          </p>
          <p>
            <span className="faucet-legend-dot is-mainnet" aria-hidden="true" />
            <span><b>Green circle (Mainnet):</b> identifies the live LUXA network <code>luxa-1</code>.</span>
          </p>
        </div>

        {!isSupported ? (
          <div className="faucet-alert warn" role="status">
            <AlertCircle size={18} />
            <div>
              <strong>Testnet faucet only:</strong>{' '}
              <Link to="/cosmos-provider-testnet/faucet">Cosmos Provider Testnet (provider)</Link>.
            </div>
          </div>
        ) : (
          <>
            <div className="faucet-pool">
              <span>Faucet balance</span>
              <strong>{poolBalance || (poolError ? 'Unavailable' : 'Loading...')}</strong>
              {poolError && <p className="faucet-error" role="status">{poolError}</p>}
            </div>

            {!acct && (
              <button type="button" className="stake-btn ghost faucet-connect" onClick={() => setPicker(true)}>
                <Wallet size={16} /> Connect wallet
              </button>
            )}

            <form className="faucet-form" onSubmit={handleClaim}>
              <label htmlFor="faucet-address">Wallet address (cosmos1...)</label>
              <input
                id="faucet-address"
                value={address}
                onChange={event => setAddress(event.target.value)}
                placeholder="cosmos1..."
                autoComplete="off"
                spellCheck="false"
                disabled={loading}
                required
              />
              <button type="submit" disabled={loading || !address.trim()}>
                <Droplets size={16} /> {loading ? 'Sending request...' : 'Request 0.1 ATOM (Testnet)'}
              </button>
            </form>

            {error && <div className="faucet-alert error" role="alert"><AlertCircle size={18} /> {error}</div>}
            {result && (
              <div className="faucet-alert success" role="status">
                <CheckCircle2 size={18} />
                <div>
                  <strong>Tokens sent successfully!</strong>
                  <p>Address: <code>{result.address}</code></p>
                  <p>Amount: <code>{result.amount}</code> (chain: {result.chainId})</p>
                  {result.txHash && (
                    <>
                      <p className="faucet-tx-hash">Transaction hash: <code>{result.txHash}</code></p>
                      <Link to={`/${chain.id}/tx/${result.txHash}`}>
                        View transaction details <ExternalLink size={14} />
                      </Link>
                    </>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

export default function NetworkLogoBadge({ isTestnet = false, networkName = 'luxa-1' }) {
  const networkLabel = isTestnet ? `TESTNET (${networkName})` : `MAINNET (${networkName})`;

  return (
    <span className={`network-logo-badge ${isTestnet ? 'is-testnet' : 'is-mainnet'}`} aria-label={networkLabel}>
      <span className="network-logo-badge__indicator" aria-hidden="true">
        <span className="network-logo-badge__pulse" />
        <span className="network-logo-badge__dot" />
      </span>
      <span>{networkLabel}</span>
    </span>
  );
}

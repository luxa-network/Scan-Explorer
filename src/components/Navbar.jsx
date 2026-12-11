export default function Navbar({ network = 'mainnet', onNetworkChange }) {
  const isTestnet = network === 'testnet';

  return (
    <div className="network-switcher" role="group" aria-label="Select network">
      <button
        type="button"
        className={!isTestnet ? 'is-active-mainnet' : ''}
        aria-pressed={!isTestnet}
        onClick={() => onNetworkChange('mainnet')}
      >
        <span className="network-switcher__dot is-mainnet" aria-hidden="true" />
        Mainnet
      </button>
      <button
        type="button"
        className={isTestnet ? 'is-active-testnet' : ''}
        aria-pressed={isTestnet}
        onClick={() => onNetworkChange('testnet')}
      >
        <span className="network-switcher__dot is-testnet" aria-hidden="true" />
        Testnet
      </button>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { BrowserRouter, Routes, Route, NavLink, Link, useNavigate, useLocation } from 'react-router-dom';
import { C, chains, selectChain } from './lib.js';
import {
  Networks, Home, Block, Tx, Validators, ValidatorDetail, Uptime, Staking, StakingCalculator,
  Governance, Account, Ibc, IbcDetail, ChainInfo, Contributors,
  BlocksList, TransactionsList, Assets, Parameters, Contracts, ContractDetail,
} from './pages.jsx';
import { ProposalDetail } from './proposalDetail.jsx';
import FaucetPage from './pages/FaucetPage.jsx';
import { AccountsDirectoryPage, AccountStatisticsPage, ChainStatisticsPage } from './pages/AccountsStatsPages.jsx';
import Navbar, { HelpMenu } from './components/Navbar.jsx';
import SpiderHubComingSoon from './components/SpiderHubComingSoon.jsx';
import {
  Home as HomeIcon, BarChart3, Globe, Network, Info, Coins, Landmark, Users,
  Search, Layers, Box, ArrowLeftRight, SlidersHorizontal, FileCode2, Droplets,
  Activity, Calculator, Sun, Moon, Menu, X, PieChart,
} from 'lucide-react';
import { KeplrButton } from './keplr.jsx';
import Social from './Social.jsx';
import { ProModal } from './components/ProModal.jsx';

function LuxaVideoAdBanner() {
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  return (
    <div className="luxa-ad-banner-wrap">
      <div className="luxa-ad-banner">
        <span className="luxa-ad-badge">SPONSORED AD</span>
        <button
          type="button"
          className="luxa-ad-close"
          onClick={() => setHidden(true)}
          aria-label="Hide sponsored banner"
        >
          ×
        </button>
        <a
          href="https://luxaecosystem.xyz/ads.html"
          target="_blank"
          rel="noopener noreferrer"
          className="luxa-ad-link"
          title="LUXA Partner Video Ad"
        >
          <video
            src="https://luxaecosystem.xyz/assets/banners/floating-ad-banner.mp4"
            poster="https://luxaecosystem.xyz/assets/banners/floating-ad-banner.webp"
            autoPlay
            muted
            loop
            playsInline
          />
        </a>
      </div>
    </div>
  );
}

const HERO_HOME_WORDS = [
  { text: 'Cosmos networks', color: '#38bdf8' },
  { text: 'sovereign L1 chains', color: '#4ade80' },
  { text: 'IBC relayers & channels', color: '#c084fc' },
  { text: 'validators & governance', color: '#facc15' },
];

const HERO_CHAIN_WORDS = [
  { text: 'any block & tx hash', color: '#38bdf8' },
  { text: 'validators & uptime', color: '#4ade80' },
  { text: 'IBC packets & channels', color: '#c084fc' },
  { text: 'on-chain proposals', color: '#facc15' },
];

function HeroBanner({ isRoot, chain, searchInput, setSearchInput, handleSearch }) {
  const words = isRoot ? HERO_HOME_WORDS : HERO_CHAIN_WORDS;
  const [wordIdx, setWordIdx] = useState(0);
  const [subIdx, setSubIdx] = useState(0);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setWordIdx(0);
    setSubIdx(0);
    setDeleting(false);
  }, [isRoot, chain.id]);

  useEffect(() => {
    const currentWord = words[wordIdx % words.length].text;
    let delay = deleting ? 32 : 55;

    if (!deleting && subIdx === currentWord.length) {
      delay = 1800;
    } else if (deleting && subIdx === 0) {
      delay = 280;
    }

    const timer = setTimeout(() => {
      if (!deleting && subIdx < currentWord.length) {
        setSubIdx(s => s + 1);
      } else if (!deleting && subIdx === currentWord.length) {
        setDeleting(true);
      } else if (deleting && subIdx > 0) {
        setSubIdx(s => s - 1);
      } else {
        setDeleting(false);
        setWordIdx(w => (w + 1) % words.length);
      }
    }, delay);

    return () => clearTimeout(timer);
  }, [subIdx, deleting, wordIdx, words]);

  const activeItem = words[wordIdx % words.length];
  const currentText = activeItem.text.slice(0, subIdx);

  return (
    <section className="hero hero-pro">
      {isRoot ? (
        <>
          <h1>
            <span className="hero-explore-yellow">Explore</span>
            <span className="hero-type-line">
              <span className="hero-typed-color" style={{ color: activeItem.color }}>
                {currentText}
              </span>
              <span
                className="hero-caret"
                style={{ backgroundColor: activeItem.color }}
                aria-hidden="true"
              />
            </span>
          </h1>

          <p className="hero-kicker">
            <span className="hk-purple">Zero-backend</span> indexing,{' '}
            <span className="hk-amber">real-time</span> telemetry,{' '}
            <span className="hk-cyan">multi-chain IBC</span> &amp;{' '}
            <span className="hk-green">non-custodial</span> staking.
          </p>
        </>
      ) : (
        <>
          <div className="hero-chain-title">
            <span className="hero-chain-emblem">
              <img
                src={chain.logo || '/logos/logo_luxa.png'}
                alt={chain.name}
                width={58}
                height={58}
                className={chain.id === 'luxa' ? 'hero-chain-logo-luxa' : ''}
              />
            </span>
            <h1>
              <span className="hero-explore-yellow">Search</span>{' '}
              <span className="hero-chain-name">{chain.name}</span>
            </h1>
          </div>

          <div className="hero-type-line hero-type-sub">
            <span className="hero-typed-color" style={{ color: activeItem.color }}>
              {currentText}
            </span>
            <span
              className="hero-caret"
              style={{ backgroundColor: activeItem.color }}
              aria-hidden="true"
            />
          </div>

          <p className="hero-kicker">
            <span className="hk-purple">Live</span> block stream,{' '}
            <span className="hk-amber">verified</span> consensus data,{' '}
            <span className="hk-cyan">IBC</span> tracking &amp;{' '}
            <span className="hk-green">instant</span> wallet lookup.
          </p>

          <p className="hero-desc">
            Direct on-chain telemetry for <strong>{chain.chainId}</strong> ({chain.display}). Query blocks, transactions, smart contracts, validator uptime, and governance proposals in real time — no account or API key required.
          </p>

          <form onSubmit={handleSearch} className="hero-search-form">
            <input
              value={searchInput}
              onChange={e => setSearchInput(e.target.value)}
              placeholder={`Block height, 64-char tx hash, ${chain.prefix}1… wallet, ${chain.prefix}valoper1…, or #proposal`}
              autoComplete="off"
            />
            <button type="submit">Search</button>
          </form>
        </>
      )}
    </section>
  );
}

function Shell() {
  const nav = useNavigate();
  const { pathname } = useLocation();
  const seg = pathname.split('/').filter(Boolean);
  const unknown = seg[0] && !chains.some(c => c.id === seg[0]);
  const isRoot = seg.length === 0;
  const isDefiPage = pathname.endsWith('/defi');
  const to = path => '/' + C.id + path;
  selectChain(seg[0]); // the first URL segment picks the chain, e.g. /luxa/validators or #/luxa/validators

  const [searchInput, setSearchInput] = useState('');
  const [searchModal, setSearchModal] = useState(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('luxa_explorer_theme') === 'light' ? 'light' : 'dark';
    } catch (_) {
      return 'dark';
    }
  });
  const navRef = useRef(null);
  const topSearchRef = useRef(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('luxa_explorer_theme', theme); } catch (_) {}
  }, [theme]);
  useEffect(() => {
    document.title = C.name + ' Explorer · ' + C.chainId;
  }, [C.id]);

  useEffect(() => { setMobileNavOpen(false); }, [pathname]);
  useEffect(() => {
    const onHashChange = () => {
      if (window.location.hash.startsWith('#/')) {
        const target = window.location.hash.slice(1) || '/';
        nav(target, { replace: true });
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [nav]);
  useEffect(() => {
    const onKey = e => {
      if (e.key === 'Escape') setMobileNavOpen(false);
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
        e.preventDefault();
        topSearchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const runUniversalSearch = raw => {
    const query = String(raw || '').trim();
    const hint = [
      'Block: 325410',
      'Tx Hash: 64-char hex',
      `Address: ${C.prefix}1...`,
      `Validator address: ${C.prefix}valoper1...`,
      'Proposal: #1',
      'Validator: SG-1 / Raqeem',
    ];

    if (!query) {
      setSearchModal({
        title: 'Empty Search Query',
        message: `Enter a block height, transaction hash, #proposal ID, ${C.name} address, or validator moniker.`,
        hint,
      });
      return;
    }

    if (/^#\d+$/.test(query)) {
      nav(`/${C.id}/governance/${query.slice(1)}`);
      setSearchInput('');
      return;
    }

    if (/^\d+$/.test(query)) {
      nav(`/${C.id}/block/${query}`);
      setSearchInput('');
      return;
    }

    if (/^[0-9a-fA-F]{64}$/.test(query)) {
      nav(`/${C.id}/tx/${query.toUpperCase()}`);
      setSearchInput('');
      return;
    }

    if (query.startsWith(`${C.prefix}valoper1`)) {
      nav(`/${C.id}/validators/${query}`);
      setSearchInput('');
      return;
    }

    if (query.startsWith(`${C.prefix}1`)) {
      nav(`/${C.id}/account/${query}`);
      setSearchInput('');
      return;
    }

    if (query.length >= 2 && !/\s{2,}/.test(query)) {
      nav(`/${C.id}/validators?q=${encodeURIComponent(query)}`);
      setSearchInput('');
      return;
    }

    setSearchModal({
      title: 'Search Format Not Recognized',
      message: `Could not match "${query}". Try searching by block height, transaction hash, #proposal, account address, or validator name.`,
      hint,
    });
  };

  const handleSearch = e => {
    e.preventDefault();
    runUniversalSearch(searchInput);
  };

  const handleNetworkChange = network => {
    const targetChainId = network === 'testnet' ? 'provider' : 'luxa-1';
    const targetChain = chains.find(chain => chain.chainId === targetChainId);
    if (!targetChain) {
      setSearchModal({
        title: 'Network Unavailable',
        message: `The ${network} network is not configured in this explorer.`,
        hint: [],
      });
      return;
    }

    nav(network === 'testnet' ? `/${targetChain.id}/faucet` : `/${targetChain.id}`);
  };

  const isBlockchainActive = ['/blocks', '/transactions', '/assets', '/parameters', '/ibc', '/contracts', '/block/', '/tx/', '/defi'].some(p => pathname.includes(p));
  const isStakingGovActive = ['/validators', '/uptime', '/staking', '/calculator', '/governance'].some(p => pathname.includes(p));
  const isEcosystemActive = pathname.endsWith('/info') || pathname.includes('/contributors') || pathname.endsWith('/faucet');

  return (
    <div className="explorer-layout">
      {mobileNavOpen && <div className="sidebar-backdrop" onClick={() => setMobileNavOpen(false)} aria-hidden="true" />}

      <aside className={'explorer-sidebar' + (mobileNavOpen ? ' open' : '')} aria-label="Main navigation">
        <div className="sidebar-head">
          <Link className="brand" to="/" title="Scan Explorer — All Networks">
            {!isRoot && (
              <img
                src={C.logo || '/logos/logo_luxa.png'}
                alt={C.name}
                width={32}
                height={32}
                className={`chain-logo${C.id === 'luxa' ? ' chain-logo-luxa' : ''}${C.type === 'testnet' ? ' chain-logo-testnet' : ' chain-logo-mainnet'}`}
              />
            )}
            <img className="brand-logo" src="/images/scan-explorer.png" alt="Scan Explorer" width="136" height="38" />
          </Link>
          <button type="button" className="sidebar-close-btn" aria-label="Close menu" onClick={() => setMobileNavOpen(false)}>
            <X size={18} />
          </button>
        </div>

        <nav className="sidebar-nav" ref={navRef}>
          <div className="sidebar-section">
            <div className="sidebar-section-title">Blockchain</div>
            <NavLink to={'/' + C.id} end className="sidebar-link"><Layers size={16} /> <span>Overview</span></NavLink>
            <NavLink to={to('/defi')} className="sidebar-link">
              <img
                src="/images/spider-hub-logo.png"
                alt=""
                width={16}
                height={16}
                style={{ borderRadius: 4, objectFit: 'contain', flexShrink: 0 }}
              />
              <span>Spider Hub</span>
            </NavLink>
            <NavLink to={to('/blocks')} className="sidebar-link"><Box size={16} /> <span>Blocks</span></NavLink>
            <NavLink to={to('/transactions')} className="sidebar-link"><ArrowLeftRight size={16} /> <span>Transactions</span></NavLink>
            <NavLink to={to('/assets')} className="sidebar-link"><Coins size={16} /> <span>Assets</span></NavLink>
            <NavLink to={to('/parameters')} className="sidebar-link"><SlidersHorizontal size={16} /> <span>Parameters</span></NavLink>
            <NavLink to={to('/ibc')} className="sidebar-link"><Network size={16} /> <span>Relayers (IBC)</span></NavLink>
            <NavLink to={to('/contracts')} className="sidebar-link"><FileCode2 size={16} /> <span>Contracts</span></NavLink>
            <NavLink to={to('/accounts')} className="sidebar-link">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="4" width="18" height="16" rx="2.5" />
                <circle cx="12" cy="12" r="3.5" />
                <path d="M12 8.5v-1M12 16.5v-1M8.5 12h-1M16.5 12h-1" />
              </svg>
              <span>Accounts</span>
            </NavLink>
            <NavLink to={to('/account-stats')} className="sidebar-link"><BarChart3 size={16} /> <span>Account Statistics</span></NavLink>
            <NavLink to={to('/chain-stats')} className="sidebar-link"><PieChart size={16} /> <span>Chain Statistics</span></NavLink>
          </div>

          <div className="sidebar-section">
            <div className="sidebar-section-title">Staking &amp; Gov</div>
            <NavLink to={to('/validators')} className="sidebar-link"><BarChart3 size={16} /> <span>Validators</span></NavLink>
            <NavLink to={to('/uptime')} className="sidebar-link"><Activity size={16} /> <span>Uptime</span></NavLink>
            <NavLink to={to('/staking')} className="sidebar-link"><Coins size={16} /> <span>Staking</span></NavLink>
            <NavLink to={to('/calculator')} className="sidebar-link"><Calculator size={16} /> <span>Calculator</span></NavLink>
            <NavLink to={to('/governance')} className="sidebar-link"><Landmark size={16} /> <span>Governance</span></NavLink>
          </div>

          <div className="sidebar-section">
            <div className="sidebar-section-title">Ecosystem</div>
            <NavLink to="/" end className="sidebar-link"><Globe size={16} /> <span>Networks</span></NavLink>
            <NavLink to={to('/faucet')} className="sidebar-link"><Droplets size={16} /> <span>Faucet</span></NavLink>
            <NavLink to={to('/info')} className="sidebar-link"><Info size={16} /> <span>Chain Info</span></NavLink>
            <NavLink to={to('/contributors')} className="sidebar-link"><Users size={16} /> <span>Contributors</span></NavLink>
          </div>
        </nav>

        <div className="sidebar-foot">
          <div className="sidebar-chain-pill">
            <img src={C.logo || '/logos/logo_luxa.png'} alt="" width={20} height={20} />
            <div className="sidebar-chain-meta">
              <b>{C.name}</b>
              <span className={C.type === 'testnet' ? 'is-testnet' : 'is-mainnet'}>
                {C.type === 'testnet' ? 'Testnet' : 'Mainnet'}
              </span>
            </div>
          </div>
        </div>
      </aside>

      <div className="explorer-shell">
        <header>
          <button
            type="button"
            className="sidebar-mobile-btn"
            aria-label="Open menu"
            onClick={() => setMobileNavOpen(true)}
          >
            <Menu size={19} />
          </button>

          {!unknown && (
            <form className="top-search" onSubmit={handleSearch} role="search" aria-label="Universal search">
              <Search size={15} className="top-search-ico" aria-hidden="true" />
              <input
                ref={topSearchRef}
                value={searchInput}
                onChange={e => setSearchInput(e.target.value)}
                placeholder={`Block, tx, ${C.prefix}1…, valoper, #prop`}
                autoComplete="off"
                aria-label="Search block, transaction, wallet, validator or proposal"
              />
              <kbd className="top-search-kbd" aria-hidden="true">/</kbd>
            </form>
          )}

          <div className="header-actions">
            <KeplrButton />
            <Navbar
              network={C.type === 'testnet' ? 'testnet' : 'mainnet'}
              onNetworkChange={handleNetworkChange}
            />
            <HelpMenu />
            <button
              id="theme"
              type="button"
              aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
              title={theme === 'light' ? 'Night mode' : 'Day mode'}
              onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
            >
              {theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}
            </button>
          </div>
        </header>

        {!isDefiPage && <LuxaVideoAdBanner />}

        {!unknown && seg.length <= 1 && (
          <HeroBanner
            isRoot={seg.length === 0}
            chain={C}
            searchInput={searchInput}
            setSearchInput={setSearchInput}
            handleSearch={handleSearch}
          />
        )}

        <main>
        {unknown ? <p>Network not found. <Link to="/">See all networks</Link></p> : (
          <Routes>
            <Route path="/" element={<Networks chains={chains} onSelectChain={chain => selectChain(chain.id)} />} />
            <Route path="/:chain" element={<Home />} />
            <Route path="/:chain/blocks" element={<BlocksList />} />
            <Route path="/:chain/transactions" element={<TransactionsList />} />
            <Route path="/:chain/assets" element={<Assets />} />
            <Route path="/:chain/parameters" element={<Parameters />} />
            <Route path="/:chain/contracts" element={<Contracts />} />
            <Route path="/:chain/contracts/:addr" element={<ContractDetail />} />
            <Route path="/:chain/accounts" element={<AccountsDirectoryPage />} />
            <Route path="/:chain/account-stats" element={<AccountStatisticsPage />} />
            <Route path="/:chain/chain-stats" element={<ChainStatisticsPage />} />
            <Route path="/:chain/block/:h" element={<Block />} />
            <Route path="/:chain/tx/:hash" element={<Tx />} />
            <Route path="/:chain/validators" element={<Validators />} />
            <Route path="/:chain/validators/:valoper" element={<ValidatorDetail />} />
            <Route path="/:chain/uptime" element={<Uptime />} />
            <Route path="/:chain/staking" element={<Staking />} />
            <Route path="/:chain/defi" element={<SpiderHubComingSoon chain={C} />} />
            <Route path="/spider-hub" element={<SpiderHubComingSoon chain={C} />} />
            <Route path="/:chain/calculator" element={<StakingCalculator />} />
            <Route path="/:chain/governance" element={<Governance />} />
            <Route path="/:chain/governance/:id" element={<ProposalDetail />} />
            <Route path="/:chain/account/:addr" element={<Account />} />
            <Route path="/:chain/ibc" element={<Ibc />} />
            <Route path="/:chain/ibc/:port/:channel" element={<IbcDetail />} />
            <Route path="/:chain/ibc/:channel" element={<IbcDetail />} />
            <Route path="/:chain/info" element={<ChainInfo />} />
            <Route path="/:chain/contributors" element={<Contributors />} />
            <Route path="/:chain/faucet" element={<FaucetPage chain={C} />} />
            <Route path="*" element={<p>Page not found.</p>} />
          </Routes>)}
      </main>
      <footer>
        <div>Open source · Apache-2.0 · <a href="https://github.com/luxa-network/Scan-Explorer">Source code</a> · <a href="https://luxaecosystem.xyz">luxaecosystem.xyz</a> · Built by the LUXA community</div>
        <div>Never share your seed phrase. LUXA will never ask for it.</div>
        <Social />
      </footer>
      <ProModal
        open={Boolean(searchModal)}
        title={searchModal?.title}
        message={searchModal?.message}
        hint={searchModal?.hint}
        onClose={() => setSearchModal(null)}
      />
      </div>
    </div>
  );
}

export default function App() { return <BrowserRouter><Shell /></BrowserRouter>; }

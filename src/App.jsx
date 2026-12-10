import { useEffect, useRef, useState } from 'react';
import { HashRouter, Routes, Route, NavLink, Link, useNavigate, useLocation } from 'react-router-dom';
import { C, chains, selectChain } from './lib.js';
import {
  Networks, Home, Block, Tx, Validators, ValidatorDetail, Uptime, Staking, StakingCalculator,
  Governance, Account, Ibc, IbcDetail, ChainInfo, Contributors,
  BlocksList, TransactionsList, Assets, Parameters, Contracts, ContractDetail,
} from './pages.jsx';
import { ProposalDetail } from './proposalDetail.jsx';
import {
  Home as HomeIcon, BarChart3, Globe, Network, Info, Coins, Landmark, Users,
  ChevronDown, Search, Layers, Box, ArrowLeftRight, SlidersHorizontal, FileCode2,
  Activity, Calculator,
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

function Shell() {
  const nav = useNavigate();
  const { pathname } = useLocation();
  const seg = pathname.split('/').filter(Boolean);
  const unknown = seg[0] && !chains.some(c => c.id === seg[0]);
  const to = path => '/' + C.id + path;
  selectChain(seg[0]); // the first URL segment picks the chain, e.g. #/luxa/validators

  const [searchInput, setSearchInput] = useState('');
  const [searchModal, setSearchModal] = useState(null);
  const [openMenu, setOpenMenu] = useState(null);
  const [theme, setTheme] = useState(() => (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));
  const navRef = useRef(null);
  const topSearchRef = useRef(null);

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => {
    document.title = C.name + ' Explorer · ' + C.chainId;
  }, [C.id]);

  // Close dropdown sub-menu on route change, outside click, or Escape; focus search on '/'
  useEffect(() => { setOpenMenu(null); }, [pathname]);
  useEffect(() => {
    const onDocClick = e => {
      if (navRef.current && !navRef.current.contains(e.target)) setOpenMenu(null);
    };
    const onKey = e => {
      if (e.key === 'Escape') setOpenMenu(null);
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
        e.preventDefault();
        topSearchRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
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

  const isBlockchainActive = ['/blocks', '/transactions', '/assets', '/parameters', '/ibc', '/contracts', '/block/', '/tx/'].some(p => pathname.includes(p));
  const isStakingGovActive = ['/validators', '/uptime', '/staking', '/calculator', '/governance'].some(p => pathname.includes(p));
  const isEcosystemActive = pathname === '/' || pathname.endsWith('/info') || pathname.includes('/contributors');

  return (
    <>
      <header>
        <Link className="brand" to={'/' + C.id}>
          {C.logo && <img className="chain-logo" src={C.logo} alt={`${C.name} logo`} width="32" height="32" />}
          <img className="brand-logo" src="/images/scan-explorer.png" alt="Scan Explorer" width="160" height="45" />
        </Link>

        <nav ref={navRef} aria-label="Main navigation">
          <NavLink to={'/' + C.id} end><HomeIcon size={15} /> Home</NavLink>

          <div className={'nav-drop' + (openMenu === 'blockchain' ? ' open' : '')}>
            <button
              type="button"
              className={'nav-drop-btn' + (isBlockchainActive ? ' active' : '')}
              aria-expanded={openMenu === 'blockchain'}
              onClick={() => setOpenMenu(m => (m === 'blockchain' ? null : 'blockchain'))}
            >
              <Layers size={15} /> Blockchain <ChevronDown size={14} className="chev" />
            </button>
            {openMenu === 'blockchain' && (
              <div className="nav-drop-menu" role="menu">
                <NavLink to={to('/blocks')} className="nav-drop-item"><Box size={15} /> Blocks</NavLink>
                <NavLink to={to('/transactions')} className="nav-drop-item"><ArrowLeftRight size={15} /> Transactions</NavLink>
                <NavLink to={to('/assets')} className="nav-drop-item"><Coins size={15} /> Assets</NavLink>
                <NavLink to={to('/parameters')} className="nav-drop-item"><SlidersHorizontal size={15} /> Parameters</NavLink>
                <NavLink to={to('/ibc')} className="nav-drop-item"><Network size={15} /> Relayers (IBC)</NavLink>
                <NavLink to={to('/contracts')} className="nav-drop-item"><FileCode2 size={15} /> Contracts</NavLink>
              </div>
            )}
          </div>

          <div className={'nav-drop' + (openMenu === 'gov' ? ' open' : '')}>
            <button
              type="button"
              className={'nav-drop-btn' + (isStakingGovActive ? ' active' : '')}
              aria-expanded={openMenu === 'gov'}
              onClick={() => setOpenMenu(m => (m === 'gov' ? null : 'gov'))}
            >
              <Landmark size={15} /> Staking &amp; Gov <ChevronDown size={14} className="chev" />
            </button>
            {openMenu === 'gov' && (
              <div className="nav-drop-menu" role="menu">
                <NavLink to={to('/validators')} className="nav-drop-item"><BarChart3 size={15} /> Validators</NavLink>
                <NavLink to={to('/uptime')} className="nav-drop-item"><Activity size={15} /> Uptime</NavLink>
                <NavLink to={to('/staking')} className="nav-drop-item"><Coins size={15} /> Staking</NavLink>
                <NavLink to={to('/calculator')} className="nav-drop-item"><Calculator size={15} /> Staking Calculator</NavLink>
                <NavLink to={to('/governance')} className="nav-drop-item"><Landmark size={15} /> Governance</NavLink>
              </div>
            )}
          </div>

          <div className={'nav-drop' + (openMenu === 'eco' ? ' open' : '')}>
            <button
              type="button"
              className={'nav-drop-btn' + (isEcosystemActive ? ' active' : '')}
              aria-expanded={openMenu === 'eco'}
              onClick={() => setOpenMenu(m => (m === 'eco' ? null : 'eco'))}
            >
              <Globe size={15} /> Ecosystem <ChevronDown size={14} className="chev" />
            </button>
            {openMenu === 'eco' && (
              <div className="nav-drop-menu" role="menu">
                <NavLink to="/" end className="nav-drop-item"><Globe size={15} /> Networks</NavLink>
                <NavLink to={to('/info')} className="nav-drop-item"><Info size={15} /> Chain Info</NavLink>
                <NavLink to={to('/contributors')} className="nav-drop-item"><Users size={15} /> Contributors</NavLink>
              </div>
            )}
          </div>
        </nav>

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
          <button id="theme" aria-label="Switch theme" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>◐</button>
        </div>
      </header>

      <LuxaVideoAdBanner />

      <section className={'hero' + (seg.length > 1 ? ' mini' : '')}>
        {seg.length === 0 ? (<>
          <h1>Explore <span>Cosmos</span> networks</h1>
          <p>Pick a network to browse blocks, transactions and validators.</p>
        </>) : (<>
          <h1>Explore the <span>{C.name}</span> blockchain</h1>
          <p>Search any block, transaction, validator, proposal or wallet. No account needed.</p>
        </>)}
        {seg.length > 0 && !unknown && seg.length <= 1 && (
          <form onSubmit={handleSearch}>
            <input value={searchInput} onChange={e => setSearchInput(e.target.value)} placeholder={`Block, tx hash, ${C.prefix}1… account, ${C.prefix}valoper1… validator, #proposal, or name`} autoComplete="off" />
            <button>Search</button>
          </form>)}
      </section>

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
            <Route path="/:chain/block/:h" element={<Block />} />
            <Route path="/:chain/tx/:hash" element={<Tx />} />
            <Route path="/:chain/validators" element={<Validators />} />
            <Route path="/:chain/validators/:valoper" element={<ValidatorDetail />} />
            <Route path="/:chain/uptime" element={<Uptime />} />
            <Route path="/:chain/staking" element={<Staking />} />
            <Route path="/:chain/calculator" element={<StakingCalculator />} />
            <Route path="/:chain/governance" element={<Governance />} />
            <Route path="/:chain/governance/:id" element={<ProposalDetail />} />
            <Route path="/:chain/account/:addr" element={<Account />} />
            <Route path="/:chain/ibc" element={<Ibc />} />
            <Route path="/:chain/ibc/:port/:channel" element={<IbcDetail />} />
            <Route path="/:chain/ibc/:channel" element={<IbcDetail />} />
            <Route path="/:chain/info" element={<ChainInfo />} />
            <Route path="/:chain/contributors" element={<Contributors />} />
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
    </>
  );
}

export default function App() { return <HashRouter><Shell /></HashRouter>; }

import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowLeftRight, TrendingUp, ShieldCheck, Activity, Globe } from 'lucide-react';

const HIGHLIGHTS = [
  {
    Icon: ArrowLeftRight,
    title: 'Cross-Chain Swaps',
    desc: 'Unified non-custodial routing across Cosmos IBC, EVM networks, and native BTC/ETH assets.',
  },
  {
    Icon: TrendingUp,
    title: 'Perpetuals Trading',
    desc: 'Live order books, real-time charting, and direct on-chain execution in one terminal.',
  },
  {
    Icon: ShieldCheck,
    title: 'Spider Vault + Keplr',
    desc: 'Connect once with full non-custodial signing, multi-chain balances, and staking controls.',
  },
  {
    Icon: Activity,
    title: 'Live Transparency',
    desc: 'Every executed swap is indexed directly on-chain and linked to Scan Explorer.',
  },
];

export default function SpiderHubComingSoon({ chain }) {
  const backPath = chain?.id ? `/${chain.id}` : '/';
  const chainName = chain?.name || 'Explorer';

  return (
    <section
      style={{
        maxWidth: 1080,
        margin: '0 auto',
        padding: '28px 16px 56px',
        color: '#f4f4f5',
      }}
    >
      <div
        style={{
          background: '#09090b',
          border: '1px solid rgba(255,255,255,0.09)',
          borderRadius: 20,
          overflow: 'hidden',
          boxShadow: '0 24px 64px rgba(0,0,0,0.55)',
        }}
      >
        {/* Top Hero */}
        <div
          style={{
            padding: '36px 28px 28px',
            textAlign: 'center',
            background:
              'radial-gradient(ellipse 65% 55% at 50% 0%, rgba(46,168,230,0.16), transparent 72%)',
            borderBottom: '1px solid rgba(255,255,255,0.06)',
          }}
        >
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 12,
              marginBottom: 18,
            }}
          >
            <img
              src="/images/spider-hub-logo.png"
              alt="Spider Hub"
              width={52}
              height={52}
              style={{
                width: 52,
                height: 52,
                borderRadius: 12,
                objectFit: 'contain',
                boxShadow: '0 0 28px rgba(46,168,230,0.22)',
              }}
            />
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
              <span
                style={{
                  fontSize: 30,
                  fontWeight: 800,
                  letterSpacing: '-0.03em',
                  color: '#ffffff',
                }}
              >
                Spider
              </span>
              <span
                style={{
                  fontSize: 18,
                  fontWeight: 700,
                  letterSpacing: '0.1em',
                  textTransform: 'uppercase',
                  color: '#2ea8e6',
                }}
              >
                Hub
              </span>
            </div>
          </div>

          <div style={{ marginBottom: 14 }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '6px 14px',
                borderRadius: 999,
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: '0.1em',
                textTransform: 'uppercase',
                color: '#2ea8e6',
                background: 'rgba(46,168,230,0.12)',
                border: '1px solid rgba(46,168,230,0.35)',
              }}
            >
              <span
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: '50%',
                  background: '#22c55e',
                  boxShadow: '0 0 8px #22c55e',
                }}
              />
              In Arrivo · Coming Soon
            </span>
          </div>

          <h1
            style={{
              fontSize: 'clamp(24px, 3.6vw, 38px)',
              fontWeight: 800,
              letterSpacing: '-0.03em',
              margin: '0 auto 12px',
              maxWidth: 700,
              color: '#ffffff',
            }}
          >
            The Unified Multi-Chain Trading Terminal
          </h1>
          <p
            style={{
              fontSize: 14.5,
              lineHeight: 1.65,
              color: '#a1a1aa',
              maxWidth: 640,
              margin: '0 auto 24px',
            }}
          >
            DeFi Hub is evolving into <strong style={{ color: '#fff' }}>Spider Hub</strong> — one
            non-custodial interface combining cross-chain swaps, live charts, staking, governance,
            and perpetuals trading. We are finalizing the launch right now.
          </p>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 12,
            }}
          >
            <Link
              to={backPath}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '10px 18px',
                borderRadius: 12,
                fontSize: 13,
                fontWeight: 700,
                color: '#ffffff',
                background: '#2ea8e6',
                textDecoration: 'none',
              }}
            >
              <ArrowLeft size={15} />
              <span>Back to {chainName}</span>
            </Link>
            <Link
              to="/"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '10px 18px',
                borderRadius: 12,
                fontSize: 13,
                fontWeight: 700,
                color: '#e4e4e7',
                background: '#141418',
                border: '1px solid rgba(255,255,255,0.12)',
                textDecoration: 'none',
              }}
            >
              <Globe size={15} />
              <span>All Networks</span>
            </Link>
          </div>
        </div>

        {/* Preview Screenshot */}
        <div style={{ padding: '26px 24px 8px' }}>
          <div
            style={{
              borderRadius: 14,
              overflow: 'hidden',
              border: '1px solid rgba(255,255,255,0.1)',
              background: '#141418',
              boxShadow: '0 18px 46px rgba(0,0,0,0.5)',
            }}
          >
            <img
              src="/images/spider-hub-preview.webp"
              alt="Spider Hub trading terminal preview"
              width={1350}
              height={618}
              style={{
                display: 'block',
                width: '100%',
                height: 'auto',
              }}
            />
          </div>
        </div>

        {/* Feature Highlights */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: 12,
            padding: '20px 24px 28px',
          }}
        >
          {HIGHLIGHTS.map(({ Icon, title, desc }) => (
            <div
              key={title}
              style={{
                background: '#141418',
                border: '1px solid rgba(255,255,255,0.08)',
                borderRadius: 14,
                padding: '16px 18px',
              }}
            >
              <div
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: 'rgba(46,168,230,0.12)',
                  color: '#2ea8e6',
                  marginBottom: 10,
                }}
              >
                <Icon size={17} />
              </div>
              <div
                style={{
                  fontSize: 13.5,
                  fontWeight: 700,
                  color: '#ffffff',
                  marginBottom: 4,
                }}
              >
                {title}
              </div>
              <div style={{ fontSize: 12, lineHeight: 1.5, color: '#a1a1aa' }}>{desc}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export interface Asset {
  denom: string;
  display: string;
  decimals: number;
}

export interface Chain {
  id: string;
  name: string;
  chainId: string;
  type?: 'mainnet' | 'testnet';
  prefix: string;
  denom: string;
  display: string;
  decimals: number;
  lcd: string;
  lcdFallbacks?: string[];
  rpc: string;
  rpcFallbacks?: string[];
  logo?: string;
  website?: string;
  coinType?: number;
  coingeckoId?: string;
  osmosisDenom?: string;
  defillamaId?: string;
  priceSourceName?: string;
  priceSourceUrl?: string;
  priceSourceBadge?: string;
  priceUnavailableLabel?: string;
  priceSourceDescription?: string;
  gasPriceStep?: { low: number; average: number; high: number };
  assets?: Asset[];
  ibcNotes?: Record<string, string>;
}
import { LedgerSigner } from '@cosmjs/ledger-amino';
import { stringToPath } from '@cosmjs/crypto';
import TransportWebBLE from '@ledgerhq/hw-transport-web-ble';
import TransportWebHID from '@ledgerhq/hw-transport-webhid';

let activeLedgerConnection = null;

function ledgerPath(chain) {
  const coinType = Number(chain.coinType ?? 118);
  if (!Number.isSafeInteger(coinType) || coinType < 0 || coinType >= 0x80000000) {
    throw new Error(`Invalid Ledger coin type for ${chain.name}.`);
  }
  return stringToPath(`m/44'/${coinType}'/0'/0/0`);
}

async function connectLedger(Transport, chain, provider, providerName) {
  await disconnectLedger();
  const transport = await Transport.create();

  try {
    const signer = new LedgerSigner(transport, {
      prefix: chain.prefix,
      hdPaths: [ledgerPath(chain)],
    });
    const [account] = await signer.getAccounts();
    if (!account?.address || !account.pubkey) {
      throw new Error('Could not read the Ledger account. Unlock the device and open the Cosmos app.');
    }

    activeLedgerConnection = { chainId: chain.id, provider, signer, transport };
    return {
      address: account.address,
      pubkey: account.pubkey,
      name: chain.name,
      id: chain.id,
      provider,
      providerName,
    };
  } catch (error) {
    await transport.close().catch(() => {});
    throw error;
  }
}

export async function connectLedgerUsb(chain) {
  if (!globalThis.navigator?.hid) {
    throw new Error('WebHID is unavailable. Use a recent Chrome, Edge, or Brave browser over HTTPS.');
  }
  return connectLedger(TransportWebHID, chain, 'ledger-usb', 'Ledger (USB)');
}

export async function connectLedgerBle(chain) {
  if (!globalThis.navigator?.bluetooth) {
    throw new Error('Web Bluetooth is unavailable. Use a supported Chrome or Edge browser over HTTPS.');
  }
  return connectLedger(TransportWebBLE, chain, 'ledger-ble', 'Ledger (Bluetooth)');
}

export function getActiveLedgerConnection() {
  return activeLedgerConnection;
}

export async function disconnectLedger() {
  const connection = activeLedgerConnection;
  activeLedgerConnection = null;
  if (connection?.transport) await connection.transport.close();
}

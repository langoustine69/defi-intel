import { createPublicClient, http, formatEther } from 'viem';
import { mainnet } from 'viem/chains';

const WALLET = '0x0C3D21e8835990427405F6FeA649f1fb8CB30ED6';
const REGISTRY = '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432';

async function main() {
  const client = createPublicClient({
    chain: mainnet,
    transport: http(),
  });
  
  const balance = await client.getBalance({ address: WALLET });
  console.log('Wallet balance:', formatEther(balance), 'ETH');
  
  const registryCode = await client.getBytecode({ address: REGISTRY });
  console.log('Registry has code:', registryCode ? 'Yes' : 'No');
  console.log('Registry code length:', registryCode?.length || 0);
}

main().catch(console.error);

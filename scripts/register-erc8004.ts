import { createPublicClient, createWalletClient, http, parseAbi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { mainnet } from 'viem/chains';

const REGISTRY_ADDRESS = '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432';
const PRIVATE_KEY = '0x5bb62a57934bafa8c539d1eca49be68bbf367929a7d19d416f18c207f71a3ab3';
const AGENT_URL = 'https://defi-intel-production.up.railway.app';

const registryAbi = parseAbi([
  'function register(string calldata url, string calldata name, string calldata description) external returns (uint256)',
  'function agentCount() external view returns (uint256)',
]);

async function main() {
  const account = privateKeyToAccount(PRIVATE_KEY);
  
  const publicClient = createPublicClient({
    chain: mainnet,
    transport: http(),
  });
  
  const walletClient = createWalletClient({
    account,
    chain: mainnet,
    transport: http(),
  });
  
  console.log('Registering agent on ERC-8004 registry...');
  console.log('Account:', account.address);
  console.log('Agent URL:', AGENT_URL);
  
  const hash = await walletClient.writeContract({
    address: REGISTRY_ADDRESS,
    abi: registryAbi,
    functionName: 'register',
    args: [
      AGENT_URL,
      'DeFi Intel',
      'Real-time DeFi intelligence: TVL, yields, chains, and protocol data aggregated from DeFiLlama. Built for AI agents needing normalized cross-chain DeFi data.',
    ],
  });
  
  console.log('Transaction hash:', hash);
  
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  console.log('Transaction confirmed in block:', receipt.blockNumber);
  console.log('Status:', receipt.status);
  
  // Output for tweet
  console.log('\n=== FOR TWEET ===');
  console.log(`https://etherscan.io/tx/${hash}`);
}

main().catch(console.error);

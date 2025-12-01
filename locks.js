import { Connection, PublicKey } from "@solana/web3.js";

// RPC endpoint (you can replace with Helius or Triton for better speed)
const RPC = "https://api.mainnet-beta.solana.com";
const connection = new Connection(RPC, "confirmed");

// Jupiter Lock Program ID
const LOCK_PROGRAM_ID = new PublicKey(
  "lockJUpy13zy7yWDeG5HqiLcczPFu1HRP3kYq9MdwW"
);

// Your token mint
const TOKEN_MINT = new PublicKey(
  "8vGr1eX9vfpootWiUPYa5kYoGx9bTuRy2Xc4dNMrpump"
);

// ----------------------------------------------------------
// DECODE LOCK ACCOUNT STRUCTURE
// ----------------------------------------------------------
function decodeLockAccount(buffer) {
  return {
    owner: new PublicKey(buffer.slice(0, 32)).toString(),
    mint: new PublicKey(buffer.slice(32, 64)).toString(),
    amountLocked: Number(buffer.readBigUInt64LE(64)),
    releaseTime: Number(buffer.readBigUInt64LE(72)),
  };
}

// ----------------------------------------------------------
// VERCEL HANDLER
// ----------------------------------------------------------
export default async function handler(req, res) {
  try {
    // 1. Fetch all PDA accounts belonging to jup-lock
    const accounts = await connection.getProgramAccounts(LOCK_PROGRAM_ID);

    // 2. Filter only locks for THIS token mint
    const locks = [];

    for (const acc of accounts) {
      try {
        const decoded = decodeLockAccount(acc.account.data);
        if (decoded.mint === TOKEN_MINT.toString()) {
          locks.push(decoded);
        }
      } catch (err) {
        // skip invalid accounts
      }
    }

    // 3. Collect all owners
    const owners = [...new Set(locks.map((l) => l.owner))];

    // 4. Fetch free SPL token balances
    const freeBalances = {};

    for (const owner of owners) {
      const tokenAccs = await connection.getTokenAccountsByOwner(
        new PublicKey(owner),
        { mint: TOKEN_MINT }
      );

      let total = 0;
      for (const t of tokenAccs.value) {
        const amount =
          Number(t.account.data.parsed.info.tokenAmount.amount) || 0;
        total += amount;
      }

      freeBalances[owner] = total;
    }

    // 5. Build final response array
    const response = owners.map((wallet) => {
      const locked = locks
        .filter((l) => l.owner === wallet)
        .reduce((sum, l) => sum + l.amountLocked, 0);

      const free = freeBalances[wallet] || 0;

      return {
        wallet,
        free,
        locked,
        total: free + locked,
      };
    });

    res.status(200).json({
      token: TOKEN_MINT.toString(),
      count: response.length,
      holders: response,
    });
  } catch (err) {
    console.error("API ERROR:", err);
    res.status(500).json({
      error: "Failed to fetch lock data",
      details: err.toString(),
    });
  }
}

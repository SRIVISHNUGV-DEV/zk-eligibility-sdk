import type { Provider } from "./types";
import * as alchemy from "./alchemy";
import { createInfuraProvider } from "./infura";

export { createInfuraProvider } from "./infura";
export type { InfuraOptions } from "./infura";
export type { Provider } from "./types";

const alchemyProvider: Provider = {
  getFirstOutboundTxBlock: alchemy.getFirstOutboundTxBlock,
  getLastOutboundTxBlock: alchemy.getLastOutboundTxBlock,
  getTotalOutboundTxCount: alchemy.getTotalOutboundTxCount,
  getCurrentBlock: alchemy.getCurrentBlock,
  getFirstTokenTransferInBlock: alchemy.getFirstTokenTransferInBlock,
};

let infuraProvider: Provider | null = null;

function selectedProvider(): Provider {
  if ((process.env.PROVIDER || "").toLowerCase() === "infura") {
    if (!infuraProvider) infuraProvider = createInfuraProvider();
    return infuraProvider;
  }
  return alchemyProvider;
}

// Alchemy unless PROVIDER=infura is set.
export const defaultProvider: Provider = {
  getFirstOutboundTxBlock: (a, c) => selectedProvider().getFirstOutboundTxBlock(a, c),
  getLastOutboundTxBlock: (a, c) => selectedProvider().getLastOutboundTxBlock(a, c),
  getTotalOutboundTxCount: (a, c) => selectedProvider().getTotalOutboundTxCount(a, c),
  getCurrentBlock: (c) => selectedProvider().getCurrentBlock(c),
  getFirstTokenTransferInBlock: (w, t, c) =>
    selectedProvider().getFirstTokenTransferInBlock(w, t, c),
};

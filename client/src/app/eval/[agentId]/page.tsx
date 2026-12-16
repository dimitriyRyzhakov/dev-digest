import { AgentEvalView } from "../_components/AgentEvalView";

/* Route: /eval/:agentId (per-agent eval history). Next 15: params is a Promise. */
export default async function AgentEvalPage({
  params,
}: {
  params: Promise<{ agentId: string }>;
}) {
  const { agentId } = await params;
  return <AgentEvalView agentId={agentId} />;
}

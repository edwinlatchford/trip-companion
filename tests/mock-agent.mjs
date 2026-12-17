// A stand-in for the ElevenLabs conversation socket, enough to drive the
// page's client tools end to end: greeting, find_places, show_places, reply.
// "Any sights ...?" and "How far is X?" get find_places alone (the second
// with to: X), then the reply: the page shows those cards itself.
import { WebSocketServer } from "ws";

export function startMock(port, events) {
  const wss = new WebSocketServer({
    port,
    handleProtocols: (protocols) => (protocols.has("convai") ? "convai" : false),
  });
  wss.on("connection", (ws, req) => {
    events.push({ type: "connect", url: req.url });
    let n = 0;
    let heard = false;
    const send = (o) => ws.send(JSON.stringify(o));
    const askTools = () =>
      send({
        type: "client_tool_call",
        client_tool_call: { tool_name: "find_places", tool_call_id: "call_1", parameters: { near: "me", kind: "shopping", limit: 2 }, expects_response: true },
      });
    const findOnly = (id, parameters) =>
      send({ type: "client_tool_call", client_tool_call: { tool_name: "find_places", tool_call_id: id, parameters, expects_response: true } });
    ws.on("message", (data) => {
      const msg = JSON.parse(String(data));
      if (msg.user_audio_chunk !== undefined) {
        if (!heard) {
          heard = true;
          events.push({ type: "audio" });
          send({ type: "user_transcript", user_transcription_event: { user_transcript: "Anything to buy around here?", event_id: ++n } });
          askTools();
        }
        return;
      }
      events.push(msg);
      if (msg.type === "conversation_initiation_client_data") {
        send({
          type: "conversation_initiation_metadata",
          conversation_initiation_metadata_event: {
            conversation_id: "conv_mock",
            agent_output_audio_format: "pcm_16000",
            user_input_audio_format: "pcm_16000",
          },
        });
        send({ type: "agent_response", agent_response_event: { agent_response: "Hi. What do you need?", event_id: ++n } });
      } else if (msg.type === "user_message") {
        const to = /^How far is (.+?)\??$/i.exec(msg.text || "")?.[1];
        if (to) findOnly(`to_${++n}`, { near: "me", to });
        else if (/\bsights\b/i.test(msg.text || "")) findOnly(`sights_${++n}`, { near: "me", kind: "sight", limit: 4 });
        else askTools();
      } else if (msg.type === "client_tool_result" && /^(to|sights)_/.test(msg.tool_call_id)) {
        let first = null;
        try {
          first = JSON.parse(msg.result).places[0];
        } catch {
          first = null;
        }
        const reply = first ? `${first.name}: ${first.walk_minutes != null ? `${first.walk_minutes} min walk` : first.where}.` : `No answer (${msg.result})`;
        send({ type: "agent_response", agent_response_event: { agent_response: reply, event_id: ++n } });
      } else if (msg.type === "client_tool_result" && msg.tool_call_id === "call_1") {
        const r = JSON.parse(msg.result);
        send({
          type: "client_tool_call",
          client_tool_call: { tool_name: "show_places", tool_call_id: "call_2", parameters: { ids: r.places.map((p) => p.id).join(","), headline: "Shops near you" }, expects_response: true },
        });
      } else if (msg.type === "client_tool_result" && msg.tool_call_id === "call_2") {
        send({ type: "agent_response", agent_response_event: { agent_response: `PMQ is the closest. (${msg.result})`, event_id: ++n } });
      }
    });
  });
  return wss;
}

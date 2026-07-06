import { createOpenAI } from '@ai-sdk/openai';
import { streamText } from 'ai';
import { fetch as expoFetch } from 'expo/fetch';

// AI SDK text lane for the response slate — separate from the Realtime voice
// socket. expo/fetch supports streaming bodies (RN's global fetch does not).
const openai = createOpenAI({
  apiKey: process.env.EXPO_PUBLIC_OPENAI_API_KEY ?? '',
  fetch: expoFetch as unknown as typeof globalThis.fetch,
});

export async function streamAnswer(
  prompt: string,
  system: string,
  onDelta: (full: string) => void,
): Promise<void> {
  const result = streamText({ model: openai('gpt-4o-mini'), system, prompt });
  let full = '';
  for await (const delta of result.textStream) {
    full += delta;
    onDelta(full);
  }
}

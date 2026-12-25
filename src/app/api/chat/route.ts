import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  type TextUIPart,
  type UIMessage,
} from 'ai';
import {
  MAX_OUTPUT_TOKENS,
  SYSTEM_PROMPT,
  SabotageMode,
  getCareerAIProvider,
} from '@/lib/ai/career-chat-config';
import {
  execute as executeInspectJob,
  inspectJobPostingTool,
} from '@/lib/ai/tools/inspect-job-posting';
import {
  MAX_REQUEST_BYTES,
  chatRequestEnvelopeSchema,
  checkDistributedRateLimit,
  checkInputCaps,
  getClientIp,
  isSabotageAllowed,
} from '@/lib/ai/ai-request-guard';
import { initiateStreamingChatWithFailover } from '@/lib/ai/provider-gateway';
import {
  createCorrelationId,
  logStructuredEvent,
  recordAIMetric,
} from '@/lib/ai/telemetry';
import { toSafeClientErrorMessage } from '@/lib/security/redaction';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export function getTextFromUIMessage(message: UIMessage): string {
  if (!message || !Array.isArray(message.parts)) {
    return '';
  }
  return message.parts
    .filter((part): part is TextUIPart => part.type === 'text')
    .map((part) => part.text)
    .join('\n');
}

export function extractJobDescriptionRequest(message: UIMessage): string | null {
  if (message?.role !== 'user') return null;
  const text = getTextFromUIMessage(message);
  const normalizedText = text.trim();
  const prefix = 'inspect this job posting:';
  if (!normalizedText.toLowerCase().startsWith(prefix)) {
    return null;
  }
  return normalizedText.substring(prefix.length).trim();
}

export async function POST(req: Request) {
  const correlationId = createCorrelationId();
  const startTime = performance.now();

  try {
    const contentLength = Number(req.headers.get('content-length') || '0');
    if (contentLength > MAX_REQUEST_BYTES) {
      return new Response(
        JSON.stringify({
          error: `Request payload exceeds maximum allowed size (${MAX_REQUEST_BYTES} bytes).`,
          correlationId,
        }),
        {
          status: 413,
          headers: {
            'Content-Type': 'application/json',
            'x-correlation-id': correlationId,
          },
        }
      );
    }

    const ip = getClientIp(req);
    const rateCheck = await checkDistributedRateLimit(ip, 'chat');
    if (!rateCheck.allowed) {
      return new Response(
        JSON.stringify({ error: 'Too many requests', correlationId }),
        {
          status: 429,
          headers: {
            'Content-Type': 'application/json',
            'x-correlation-id': correlationId,
            'x-ratelimit-remaining': String(rateCheck.remaining),
          },
        }
      );
    }

    const rawText = await req.text();
    if (rawText.length > MAX_REQUEST_BYTES) {
      return new Response(
        JSON.stringify({
          error: 'Request payload exceeds maximum allowed size.',
          correlationId,
        }),
        {
          status: 413,
          headers: {
            'Content-Type': 'application/json',
            'x-correlation-id': correlationId,
          },
        }
      );
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      return new Response(
        JSON.stringify({ error: 'Invalid JSON request body.', correlationId }),
        {
          status: 400,
          headers: {
            'Content-Type': 'application/json',
            'x-correlation-id': correlationId,
          },
        }
      );
    }

    // Check raw messages first so checkInputCaps error messages stay consistent
    const rawObj =
      parsedJson && typeof parsedJson === 'object'
        ? (parsedJson as { messages?: UIMessage[]; sabotage?: unknown })
        : {};

    if (rawObj.sabotage !== undefined && !isSabotageAllowed()) {
      return new Response(
        JSON.stringify({
          error: 'Development failure simulation is disabled in production.',
          correlationId,
        }),
        {
          status: 403,
          headers: {
            'Content-Type': 'application/json',
            'x-correlation-id': correlationId,
          },
        }
      );
    }

    const capsError = checkInputCaps(rawObj.messages);
    if (capsError) {
      return new Response(JSON.stringify({ error: capsError, correlationId }), {
        status: 400,
        headers: {
          'Content-Type': 'application/json',
          'x-correlation-id': correlationId,
        },
      });
    }

    const envelope = chatRequestEnvelopeSchema.safeParse(parsedJson);
    if (!envelope.success) {
      return new Response(
        JSON.stringify({
          error: 'Invalid request parameters.',
          correlationId,
        }),
        {
          status: 400,
          headers: {
            'Content-Type': 'application/json',
            'x-correlation-id': correlationId,
          },
        }
      );
    }

    const messages = rawObj.messages!;
    const sabotage = isSabotageAllowed() ? envelope.data.sabotage : undefined;
    const provider = getCareerAIProvider();

    const isRateLimit = sabotage === ('rate-limit' satisfies SabotageMode);
    if (isRateLimit) {
      return new Response(JSON.stringify({ error: 'Too many requests' }), {
        status: 429,
        headers: {
          'Content-Type': 'application/json',
          'x-correlation-id': correlationId,
        },
      });
    }

    const isSlowResponse = sabotage === ('slow-response' satisfies SabotageMode);
    const isMidStreamError = sabotage === ('mid-stream' satisfies SabotageMode);

    if (provider.type === 'demo' || isSlowResponse || isMidStreamError) {
      const lastMessage = messages[messages.length - 1]!;
      const jobDescription = extractJobDescriptionRequest(lastMessage);
      const isToolRequest = jobDescription !== null;

      recordAIMetric({
        correlationId,
        operationName: 'career-chat-demo-stream',
        provider: 'demo',
        model: 'deterministic-demo',
        latencyMs: Number((performance.now() - startTime).toFixed(2)),
        success: !isMidStreamError,
        isDemo: true,
        failoverOccurred: false,
        attempts: 1,
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
        timestamp: new Date().toISOString(),
      });

      const stream = createUIMessageStream({
        execute: async ({ writer }) => {
          if (isSlowResponse) {
            await new Promise((r) => setTimeout(r, 2000));
          } else {
            await new Promise((r) => setTimeout(r, 60));
          }

          if (isToolRequest) {
            const toolCallId = crypto.randomUUID();
            const input = { jobDescription };

            writer.write({
              type: 'tool-input-start',
              toolCallId,
              toolName: 'inspectJobPosting',
            });
            await new Promise((r) => setTimeout(r, 150));

            writer.write({
              type: 'tool-input-available',
              toolCallId,
              toolName: 'inspectJobPosting',
              input,
            });
            await new Promise((r) => setTimeout(r, 200));

            try {
              const output = await executeInspectJob(input);
              writer.write({
                type: 'tool-output-available',
                toolCallId,
                output,
              });
            } catch (error) {
              writer.write({
                type: 'tool-output-error',
                toolCallId,
                errorText: toSafeClientErrorMessage(error),
              });
            }
            return;
          }

          const textPartId = crypto.randomUUID();

          writer.write({
            type: 'text-start',
            id: textPartId,
          });

          if (isMidStreamError) {
            writer.write({ type: 'text-delta', id: textPartId, delta: 'Here is a ' });
            await new Promise((r) => setTimeout(r, 120));
            writer.write({ type: 'text-delta', id: textPartId, delta: 'simulated ' });
            await new Promise((r) => setTimeout(r, 120));
            writer.write({
              type: 'text-delta',
              id: textPartId,
              delta: 'response that will fail',
            });
            await new Promise((r) => setTimeout(r, 120));

            writer.write({
              type: 'error',
              errorText: 'Simulated mid-stream failure',
            });
            return;
          }

          const text =
            '[Deterministic Demo Mode]\n\nNo live AI provider API key is configured on the server, so HIT.AI is streaming a deterministic offline response.\n\nEvidence-based guidance:\n- Compare concrete responsibilities against verified projects and skills in your profile.\n- Highlight measurable engineering deliverables without inventing qualifications or ATS percentages.\n- Use Job Prioritizer, CV Intelligence, Cover Letter Generator, or Interview Simulator for structured deterministic analysis.\n\nConfigure GROQ_API_KEY (primary) or ANTHROPIC_API_KEY (secondary failover) for live LLM generation.';
          const words = text.split(' ');

          for (const word of words) {
            if (req.signal.aborted) {
              break;
            }
            writer.write({
              type: 'text-delta',
              id: textPartId,
              delta: word + ' ',
            });
            await new Promise((r) => setTimeout(r, 35));
          }

          if (!req.signal.aborted) {
            writer.write({
              type: 'text-end',
              id: textPartId,
            });
          }
        },
      });

      return createUIMessageStreamResponse({
        stream,
        headers: {
          'x-correlation-id': correlationId,
          'x-hitai-mode': 'demo',
        },
      });
    }

    const modelMessages = await convertToModelMessages(messages);
    const { response } = await initiateStreamingChatWithFailover({
      system: SYSTEM_PROMPT,
      messages: modelMessages,
      tools: {
        inspectJobPosting: inspectJobPostingTool,
      },
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      abortSignal: req.signal,
      correlationId,
    });

    return response;
  } catch (error) {
    logStructuredEvent('error', 'Error in /api/chat route', {
      correlationId,
      error: toSafeClientErrorMessage(error),
    });
    return new Response(
      JSON.stringify({
        error: 'An unexpected error occurred while processing your request.',
        correlationId,
      }),
      {
        status: 500,
        headers: {
          'Content-Type': 'application/json',
          'x-correlation-id': correlationId,
        },
      }
    );
  }
}

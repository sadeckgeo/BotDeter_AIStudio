/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/
import { useEffect, useRef } from 'react';
import {
  Modality,
  FunctionDeclaration,
  Type,
  LiveServerToolCall,
} from '@google/genai';

import BasicFace from '../basic-face/BasicFace';
import { useLiveAPIContext } from '../../../contexts/LiveAPIContext';
import { createSystemInstructions } from '@/lib/prompts';
import { useAgent, useUser } from '@/lib/state';

// Tool function to fetch CSV data from a URL
async function getCSVData({ url }: { url: string }): Promise<string> {
  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    const text = await response.text();
    // Get header and first 10 rows to keep it concise for the model
    const lines = text.split('\n').slice(0, 11);
    const data = lines.map(row => row.split(',').map(cell => cell.trim()));
    return JSON.stringify(data);
  } catch (error) {
    console.error('Failed to fetch or process CSV data:', error);
    const errorMessage =
      error instanceof Error ? error.message : 'An unknown error occurred.';
    return JSON.stringify({
      error: `Could not retrieve data from the provided URL. Reason: ${errorMessage}`,
    });
  }
}

// Tool declaration for the Gemini API
const getCSVDataTool: FunctionDeclaration = {
  name: 'getCSVData',
  description:
    'Fetches and reads the first 10 rows of data from a public CSV file given its URL. Returns the data as a JSON string (array of arrays).',
  parameters: {
    type: Type.OBJECT,
    properties: {
      url: {
        type: Type.STRING,
        description: 'The public URL of the CSV file to be read.',
      },
    },
    required: ['url'],
  },
};

export default function KeynoteCompanion() {
  const { client, connected, setConfig } = useLiveAPIContext();
  const faceCanvasRef = useRef<HTMLCanvasElement>(null);
  const user = useUser();
  const { current } = useAgent();

  // Set the configuration for the Live API, including the new tool
  useEffect(() => {
    setConfig({
      responseModalities: [Modality.AUDIO],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: current.voice },
        },
      },
      systemInstruction: {
        parts: [
          {
            text: createSystemInstructions(current, user),
          },
        ],
      },
      tools: [{ functionDeclarations: [getCSVDataTool] }],
    });
  }, [setConfig, user, current]);

  // Initiate the session when the Live API connection is established
  // Instruct the model to send an initial greeting message and analyze the CSV
  useEffect(() => {
    const beginSession = async () => {
      if (!connected) return;
      client.send(
        {
          text: 'Please greet the user, introduce yourself, and then analyze the data from this spreadsheet for me: https://docs.google.com/spreadsheets/d/e/2PACX-1vTAI1KbsU7fIzHeadGp5JGJaxCph2iEtYkgAEdLB7nxQSWF9RAEkGf8bYul92kMj3f6kQMSQZi2J73u/pub?output=csv',
        },
        true
      );
    };
    beginSession();
  }, [client, connected]);

  // Listen for and handle tool calls from the model
  useEffect(() => {
    if (!connected) return;

    const handleToolCall = async (toolCall: LiveServerToolCall) => {
      // The `functionCalls` property should be an array, but the API might
      // send a single object if there's only one. This ensures we can
      // iterate over it correctly.
      if (toolCall.functionCalls) {
        const calls = Array.isArray(toolCall.functionCalls)
          ? toolCall.functionCalls
          : [toolCall.functionCalls];

        for (const functionCall of calls) {
          if (functionCall.name === 'getCSVData') {
            try {
              const args = functionCall.args as { url: string };
              console.log(`Executing tool getCSVData with URL: ${args.url}`);

              const result = await getCSVData(args);

              client.sendToolResponse({
                functionResponses: [
                  {
                    name: 'getCSVData',
                    response: { content: result },
                  },
                ],
              });
            } catch (error) {
              console.error('Error executing tool:', error);
              client.sendToolResponse({
                functionResponses: [
                  {
                    name: 'getCSVData',
                    response: {
                      content: JSON.stringify({
                        error: 'Failed to execute the getCSVData tool.',
                      }),
                    },
                  },
                ],
              });
            }
          }
        }
      }
    };

    client.on('toolcall', handleToolCall);
    return () => {
      client.off('toolcall', handleToolCall);
    };
  }, [client, connected]);

  return (
    <div className="keynote-companion">
      <BasicFace canvasRef={faceCanvasRef!} color={current.bodyColor} />
    </div>
  );
}
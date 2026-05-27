
import { GoogleGenAI } from "@google/genai";

// The API_KEY is expected to be available in the environment variables.
// The GoogleGenAI constructor will handle authentication.
const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

type LatLng = {
    latitude: number;
    longitude: number;
};

export const analyzeImageWithGrounding = async (base64ImageData: string, userLocation?: LatLng) => {
    try {
        const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: {
                parts: [
                    {
                        text: "Analyze this image. If it's an object, identify it, describe it, and find where to buy it online. If it's a place, identify it, provide interesting facts, and find it on a map. If it's text, transcribe it. Provide a concise, helpful summary.",
                    },
                    {
                        inlineData: {
                            mimeType: 'image/jpeg',
                            data: base64ImageData,
                        },
                    },
                ],
            },
            config: {
                tools: [{ googleSearch: {} }, { googleMaps: {} }],
                ...(userLocation && {
                    toolConfig: {
                        retrievalConfig: {
                            latLng: userLocation
                        }
                    }
                })
            }
        });

        const text = response.text;
        const sources = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];

        return { text, sources };
    } catch (error) {
        console.error("Error analyzing image with Gemini:", error);
        throw new Error("Failed to get analysis from Gemini API.");
    }
};

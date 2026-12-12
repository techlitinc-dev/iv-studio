// Browser-safe GPT Image model metadata shared by Settings and the service implementation.
export const GPT_MODELS = [
  { id: 'gpt-image-2.6-flare', label: 'GPT Image 2.6 Flare', note: 'Cheapest: made for sketches and drafts, about a fifth of Mini’s price.', perPicture: 0.002 },
  { id: 'gpt-image-1-mini', label: 'GPT Image 1 Mini', note: 'The previous cheap one: very close to GPT Image 1 in quality.', perPicture: 0.011 },
  { id: 'gpt-image-1', label: 'GPT Image 1', note: 'The previous generation’s best.', perPicture: 0.042 },
  { id: 'gpt-image-2.6-sunburst', label: 'GPT Image 2.6 Sunburst', note: 'The best quality OpenAI makes, the dearest.', perPicture: 0.09 }
]
export const DEFAULT_GPT_MODEL = GPT_MODELS[0].id
export const GPT_MODEL = DEFAULT_GPT_MODEL
export const gptModelOk = (m) => GPT_MODELS.some((x) => x.id === m)
export const gptPicturePrice = (m) => GPT_MODELS.find((x) => x.id === m)?.perPicture ?? null
export const GPT_SIZES = { '1:1': '1024x1024', '16:9': '1536x1024', '4:3': '1536x1024', '3:2': '1536x1024', '9:16': '1024x1536', '3:4': '1024x1536', '2:3': '1024x1536' }

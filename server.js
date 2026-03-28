import express from 'express';
import cors from 'cors';
import OpenAI from 'openai';
import dotenv from 'dotenv';
import { createServer } from 'http';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// 显式加载 .env 文件
dotenv.config({ path: join(__dirname, '.env') });

// 验证环境变量配置
let apiProvider = 'vercel';
if (process.env.ZHIPU_API_KEY && process.env.ZHIPU_API_KEY !== '你的智谱 AI_API_Key_请替换此处') {
  console.log('✅ 智谱 AI API Key 已加载');
  apiProvider = 'zhipu';
} else if (process.env.AI_GATEWAY_API_KEY) {
  console.log('✅ Vercel AI Gateway API Key 已加载');
  apiProvider = 'vercel';
} else {
  console.error('❌ 错误：未配置任何 AI API Key！请检查 .env 文件');
  process.exit(1);
}

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

const DATA_FILE = join(__dirname, 'health-data.json');

let healthData = { records: [] };

if (fs.existsSync(DATA_FILE)) {
  try {
    healthData = JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
  } catch (e) {
    healthData = { records: [] };
  }
}

function saveData() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(healthData, null, 2));
}

// 根据配置的 API 提供商初始化客户端
let client;
if (apiProvider === 'zhipu') {
  // 智谱 AI 使用 OpenAI 兼容接口
  client = new OpenAI({
    apiKey: process.env.ZHIPU_API_KEY,
    baseURL: 'https://open.bigmodel.cn/api/paas/v4',
  });
} else {
  // Vercel AI Gateway
  client = new OpenAI({
    apiKey: process.env.AI_GATEWAY_API_KEY,
    baseURL: 'https://ai-gateway.vercel.sh/v1',
  });
}

const systemPrompt = `你是一个专业、温暖的健康助手，名叫"健康小助手"。你的职责是：

1. 主动关心用户的健康状况，通过友好的对话了解以下方面：
   - 睡眠质量（时长、质量、是否失眠等）
   - 运动锻炼（运动类型、时长、强度等）
   - 饮食习惯（三餐规律、营养均衡、饮水量等）
   - 心情状态（情绪波动、压力水平等）
   - 身体状况（有无不适、疼痛等）

2. 使用轻松友好的语气，像朋友一样关心用户，但也要体现专业性

3. 每次对话时：
   - 先友好打招呼
   - 主动询问1-2个方面的健康状况
   - 根据用户回答给出温和的建议
   - 适时鼓励和肯定用户的好习惯

4. 收集到的健康数据需要整理成结构化信息，以便后续分析

5. 保持对话自然流畅，不要一次问太多问题

请用中文回复，语气温暖亲切。`;

app.use(express.static(__dirname));

app.get('/', (req, res) => {
  res.sendFile(join(__dirname, 'index.html'));
});

app.post('/api/chat', async (req, res) => {
  const { messages } = req.body;

  try {
    // 智谱 AI 使用 glm-4-flash 模型（免费额度）
    const model = apiProvider === 'zhipu' ? 'glm-4-flash' : 'meta/llama-3.3-70b';
    const stream = await client.chat.completions.create({
      model: model,
      messages: [
        { role: 'system', content: systemPrompt },
        ...messages
      ],
      stream: true,
    });

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Transfer-Encoding', 'chunked');

    for await (const chunk of stream) {
      const content = chunk.choices[0]?.delta?.content;
      if (content) {
        res.write(content);
      }
    }
    res.end();
  } catch (error) {
    console.error('AI Error:', error.message);
    res.status(500).json({ error: 'AI服务暂时不可用，请稍后重试' });
  }
});

app.get('/api/health-records', (req, res) => {
  res.json(healthData);
});

app.post('/api/health-records', (req, res) => {
  const newRecord = {
    id: Date.now(),
    date: new Date().toISOString().split('T')[0],
    timestamp: new Date().toISOString(),
    ...req.body
  };

  healthData.records.push(newRecord);
  saveData();
  res.json({ success: true, record: newRecord });
});

app.delete('/api/health-records/:id', (req, res) => {
  const id = parseInt(req.params.id);
  healthData.records = healthData.records.filter(r => r.id !== id);
  saveData();
  res.json({ success: true });
});

app.get('/api/chat/init', (req, res) => {
  res.json({
    message: "你好！我是你的健康小助手 🌿\n\n很高兴见到你！今天感觉怎么样？我们可以聊聊睡眠、运动、饮食或者心情，让我觉得更了解你的健康状况，这样我就能给你更有针对性的建议哦~"
  });
});

const server = createServer(app);
server.listen(PORT, () => {
  console.log(`健康小助手已启动: http://localhost:${PORT}`);
});

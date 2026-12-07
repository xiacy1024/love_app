

from langchain_openai import ChatOpenAI
from pydantic import BaseModel, Field
from langchain_core.prompts import PromptTemplate
from langchain_openai import ChatOpenAI
from langgraph.graph import StateGraph, END

import os
api_key = os.getenv("MODEL_API_KEY", "")   # deepseek
base_url = os.getenv("MODEL_BASE_URL", "")  #
model_name = os.getenv("MODEL_NAME", "")

llm = ChatOpenAI(
    model = model_name, openai_api_key = api_key, openai_api_base = base_url,
    temperature=0.1, max_tokens=2048,
    # extra_body={"enable_thinking": False}  # qwen
    extra_body = {"thinking": {"type": "disabled"}}# deepseek
)

from sentence_transformers import SentenceTransformer, util
def get_sbert_emb():
    sbert_model = SentenceTransformer('../../../work/models/shibing624/text2vec-base-chinese')
    # sbert_model = SentenceTransformer('shibing624/text2vec-base-chinese')

    from base_utils import personality_tag_list

    personality_tag_embed_dic = {}
    for tag in personality_tag_list:
        personality_tag_embed_dic[tag] = sbert_model.encode([tag])

    return personality_tag_embed_dic, sbert_model

personality_tag_embed_dic, sbert_model = get_sbert_emb()

def get_emb_sim_dic(desc):
    desc_embedding = sbert_model.encode([desc])
    emb_sim_dic =  { key: util.cos_sim(desc_embedding, personality_tag_embed_dic[key])
                     for key in personality_tag_embed_dic.keys()}
    return emb_sim_dic


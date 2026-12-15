import {products,settings} from '../demo.json'
export const API_BASE = import.meta.env.BASE_URL
export const absoluteApiUrl = s => /^data:image\//.test(s) ? s : ''
const deny=async()=>{throw new Error('Offline preview')}
export default {post:deny,put:deny,patch:deny,delete:deny,async get(path){
 const data=path==='/products'?products:path==='/public-settings'?settings:path==='/public/nostr-testimonials'?[]:products.find(p=>path==='/products/'+p.id)
 if(!data)return deny()
 return {data:structuredClone(data)}
}}

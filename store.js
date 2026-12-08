export function emptyLedger() {
  return {version: 1, products: [], tags: [], orders: [], batches: []};
}

export function validate(data) {
  if (data?.version !== 1) throw Error("无法识别账本版本。");
  for (const key of ["products", "tags", "orders", "batches"]) {
    const rows = data[key];
    if (!Array.isArray(rows) || rows.some(r => !r || !["string", "number"].includes(typeof r.id))
        || new Set(rows.map(r => r.id)).size !== rows.length) throw Error("账本格式有误：" + key);
  }
  const tags = new Set(data.tags.map(t => t.id));
  if (data.tags.some(t => typeof t.name !== "string" || typeof t.group_name !== "string")
      || data.products.some(p => typeof p.name !== "string" || !Number.isInteger(p.quantity)
        || !Number.isFinite(Number(p.price)) || !Array.isArray(p.tag_ids)
        || p.tag_ids.some(id => !tags.has(id)))) throw Error("商品或标签数据不完整。");
  return data;
}

function encode(text) {
  const bytes = new TextEncoder().encode(text);
  const parts = [];
  for (let i = 0; i < bytes.length; i += 8192)
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  return btoa(parts.join(""));
}

export class Repository {
  constructor(name, token) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(name) || name.split("/").some(s => s === "." || s === ".."))
      throw Error("请填写 账号/仓库名。");
    this.url = "https://api.github.com/repos/" + name;
    this.token = token;
  }
  async request(path, options = {}) {
    return fetch(this.url + path, {...options, redirect:"error", cache:"no-store",
      headers:{Authorization:"Bearer " + this.token, Accept:"application/vnd.github+json",
        "Content-Type":"application/json"}});
  }
  async checkRepo() {
    const res = await this.request("");
    if (!res.ok) throw Object.assign(Error("无法访问仓库，请核对仓库名和令牌权限（" + res.status + "）。"), {status:res.status});
    const meta = await res.json();
    if (!meta.private) throw Error("请使用私有数据仓库。");
    return meta.default_branch;
  }
  async load() {
    this.branch = await this.checkRepo();
    const res = await this.request("/contents/ledger.json?ref=" + encodeURIComponent(this.branch));
    if (res.status === 404) {
      const root = await this.request("/branches/" + encodeURIComponent(this.branch));
      if (!root.ok) throw Error("请先在数据仓库建立默认分支，例如添加 README，并检查令牌读取权限。");
      this.sha = null;
      return emptyLedger();
    }
    if (!res.ok) throw Error("读取账本失败（" + res.status + "）。");
    const file = await res.json();
    let encoded = file.content;
    if (!encoded) {
      const blob = await this.request("/git/blobs/" + file.sha);
      if (!blob.ok) throw Error("无法读取账本内容。");
      encoded = (await blob.json()).content;
    }
    const data = validate(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)))));
    this.sha = file.sha;
    return data;
  }
  async save(data) {
    validate(data);
    if (await this.checkRepo() !== this.branch) throw Error("默认分支已变动，请刷新账本。");
    const body = {message:"Update purchase ledger", branch:this.branch, content:encode(JSON.stringify(data))};
    if (this.sha) body.sha = this.sha;
    const res = await this.request("/contents/ledger.json", {method:"PUT",body:JSON.stringify(body)});
    if (res.status === 409 || res.status === 422) throw Error("未保存。账本可能已有新版本，请刷新后重新编辑。");
    if (!res.ok) throw Error("未保存，请检查令牌写入权限或分支保护（" + res.status + "）。");
    this.sha = (await res.json()).content.sha;
  }
}

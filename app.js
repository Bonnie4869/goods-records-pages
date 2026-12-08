import {Repository, validate} from "./store.js";

const $ = id => document.getElementById(id);
const fields = [
  ["name","商品名称","text"], ["shop_name","店铺","text"], ["variant","型号款式","text"],
  ["quantity","数量","number"], ["price","单件实付（元）","number"], ["original_price","单件原价（元）","number"],
  ["shipping_fee","运费（元）","number"], ["purchased_at","购买时间","datetime-local"],
  ["product_url","商品链接","url"], ["image_url","图片网址","url"], ["description","详情","textarea"]
];
let repo, ledger, editing, busy = false;
const node = (tag, text) => Object.assign(document.createElement(tag), {textContent:text});
for (const [key,label,type] of fields) {
  const wrap = node("label",label);
  const input = document.createElement(type === "textarea" ? type : "input");
  if (type !== "textarea") input.type = type;
  input.name = key;
  input.required = ["quantity","price","name"].includes(key);
  if (type === "number") {
    input.step = key === "quantity" ? "1" : "0.01";
    input.min = key === "quantity" ? "1" : "0";
  }
  if (type === "datetime-local") input.step = "any";
  wrap.append(input); $("fields").append(wrap);
}
async function run(task) {
  if (busy) return;
  busy = true;
  const buttons = [...document.querySelectorAll("button,input[type=file]")];
  buttons.forEach(b => b.disabled = true);
  $("status").textContent = "正在连接 GitHub…";
  $("editStatus").textContent = "";
  try { await task(); }
  catch (err) {
    $("status").textContent = err.message;
    if ($("editor").open) $("editStatus").textContent = err.message;
  } finally {busy = false; buttons.forEach(b => b.disabled = false);}
}
function draw() {
  const term = $("search").value.trim().toLowerCase();
  const tagNames = new Map(ledger.tags.map(t => [t.id, t.group_name + "：" + t.name]));
  const items = $("items"); items.replaceChildren();
  let count = 0, cents = 0, lines = 0;
  const rows = [...ledger.products].sort((a,b) => (b.purchased_at || "").localeCompare(a.purchased_at || ""));
  for (const p of rows) {
    const tags = p.tag_ids.map(id => tagNames.get(id)).join(" · ");
    if (![p.name,p.shop_name,p.variant,p.description,tags].join(" ").toLowerCase().includes(term)) continue;
    count += p.quantity; cents += Math.round(Number(p.price)*100)*p.quantity; lines++;
    const card = document.createElement("article"), info = document.createElement("div");
    info.append(node("strong",p.name),node("p",[p.shop_name,p.variant,p.purchased_at?.slice(0,10)].filter(Boolean).join(" · ")),
      node("p","¥ " + p.price + " × " + p.quantity + (tags ? "　" + tags : "")));
    const edit = node("button","编辑"); edit.onclick = () => openEditor(p);
    const remove = node("button","删除"); remove.onclick = () => {
      if (confirm("从私有账本删除「" + p.name + "」？")) run(async () => {
        await save({...ledger,products:ledger.products.filter(item => item.id !== p.id)});
      });
    };
    card.append(info,edit,remove); items.append(card);
  }
  $("summary").textContent = lines + " 条记录 · " + count + " 件商品 · 商品实付 ¥ " + (cents/100).toFixed(2);
  $("migration").hidden = ["products","tags","orders","batches"].some(k => ledger[k].length);
}
function openEditor(product) {
  if (busy) return;
  editing = product;
  $("edit").reset(); $("editStatus").textContent = "";
  $("editTitle").textContent = product ? "编辑商品" : "新增商品";
  for (const [key] of fields) $("edit").elements[key].value = product?.[key] ?? ({quantity:1,price:"0.00",shipping_fee:"0.00"}[key] ?? "");
  $("tagList").replaceChildren();
  for (const tag of ledger.tags) {
    const label = node("label",tag.group_name + "：" + tag.name);
    const box = document.createElement("input"); box.type = "checkbox";
    box.checked = product?.tag_ids.includes(tag.id) || false;
    label.prepend(box); $("tagList").append(label);
  }
  $("editor").showModal();
}
async function save(next) {
  await repo.save(next); ledger = next; draw();
  $("status").textContent = "已保存到私有 GitHub 仓库。";
}
const loginKey = "goods-records-pages.remembered-login.v1";
async function connect(name, token) {
  const session = new Repository(name, token);
  const data = await session.load(); repo = session; ledger = data; $("token").value = "";
  $("login").hidden = true; $("ledger").hidden = $("logout").hidden = false; draw();
  $("status").textContent = "已连接 " + name;
}
$("login").onsubmit = e => {e.preventDefault(); run(async () => {
  const name = $("repository").value.trim(), token = $("token").value.trim();
  const remember = $("remember").checked;
  await connect(name, token);
  try {
    if (remember) localStorage.setItem(loginKey, JSON.stringify({name, token}));
    else localStorage.removeItem(loginKey);
  } catch {
    $("status").textContent = "已连接。浏览器阻止了登录设置的保存。";
  }
});};
$("logout").onclick = () => {
  try { localStorage.removeItem(loginKey); }
  catch { $("status").textContent = "请在浏览器中清除此网站的数据以退出登录。"; return; }
  location.reload();
};
window.addEventListener("storage", event => {
  if (repo && (event.key === loginKey || event.key === null)) location.reload();
});
async function restoreLogin() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(loginKey)); } catch { return; }
  if (typeof saved?.name !== "string" || typeof saved.token !== "string") return;
  $("repository").value = saved.name; $("remember").checked = true;
  await run(async () => {
    try { await connect(saved.name, saved.token); }
    catch (err) {
      if (err.status === 401) {
        localStorage.removeItem(loginKey);
        throw Error("保存的令牌已失效，请输入新令牌重新连接。");
      }
      throw err;
    }
  });
}
restoreLogin();
$("reload").onclick = () => run(async () => {ledger = await repo.load(); draw(); $("status").textContent = "已读取最新账本。";});
$("new").onclick = () => openEditor(null);
$("search").oninput = () => { if (!busy) draw(); };
$("cancel").onclick = () => $("editor").close();
$("editor").oncancel = e => { if (busy) e.preventDefault(); };
$("edit").onsubmit = e => {e.preventDefault(); run(async () => {
  const now = new Date().toISOString();
  const p = {...(editing || {id:crypto.randomUUID(),created_at:now}), updated_at:now};
  for (const [key] of fields) {
    const input = $("edit").elements[key];
    const value = input.value.trim();
    p[key] = key === "quantity" ? Number(value) : value || null;
  }
  if (!p.name) throw Error("请填写商品名称。");
  const tags = [...ledger.tags];
  p.tag_ids = [...$("tagList").querySelectorAll("input")].flatMap((box,i) => box.checked ? [tags[i].id] : []);
  for (const entry of $("newTags").value.split(/\r?\n/).map(s => s.trim()).filter(Boolean)) {
    const match = /^([^：:]+)[：:](.+)$/.exec(entry);
    const group = match ? match[1].trim() : "其他", name = match ? match[2].trim() : entry;
    let tag = tags.find(t => t.name === name && t.group_name === group);
    if (!tag) {tag = {id:crypto.randomUUID(),name,group_name:group,created_at:now}; tags.push(tag);}
    if (!p.tag_ids.includes(tag.id)) p.tag_ids.push(tag.id);
  }
  const products = editing ? ledger.products.map(row => row.id === p.id ? p : row) : [...ledger.products,p];
  await save({...ledger,tags,products}); $("editor").close();
});};
$("importFile").onchange = e => {
  const file = e.target.files[0]; e.target.value = "";
  if (file) run(async () => {
    const data = validate(JSON.parse(await file.text()));
    if (!confirm("将 " + data.products.length + " 条商品、" + data.orders.length + " 笔订单和 " + data.tags.length + " 个标签写入当前私有仓库？")) {
      $("status").textContent = "已取消导入。"; return;
    }
    await save(data);
  });
};

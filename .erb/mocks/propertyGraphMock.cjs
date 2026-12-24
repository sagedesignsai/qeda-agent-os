var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __hasOwnProp = Object.prototype.hasOwnProperty;
function __accessProp(key) {
  return this[key];
}
var __toCommonJS = (from) => {
  var entry = (__moduleCache ??= new WeakMap).get(from), desc;
  if (entry)
    return entry;
  entry = __defProp({}, "__esModule", { value: true });
  if (from && typeof from === "object" || typeof from === "function") {
    for (var key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(entry, key))
        __defProp(entry, key, {
          get: __accessProp.bind(from, key),
          enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable
        });
  }
  __moduleCache.set(from, entry);
  return entry;
};
var __moduleCache;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, {
      get: all[name],
      enumerable: true,
      configurable: true
    });
};

// node_modules/property-graph/dist/index.mjs
var exports_index = {};
__export(exports_index, {
  $attributes: () => $attributes,
  $immutableKeys: () => $immutableKeys,
  EventDispatcher: () => EventDispatcher,
  Graph: () => Graph,
  GraphEdge: () => GraphEdge,
  GraphNode: () => GraphNode,
  RefList: () => RefList,
  RefMap: () => RefMap,
  RefSet: () => RefSet
});
module.exports = __toCommonJS(exports_index);
var EventDispatcher = class {
  _listeners = {};
  addEventListener(type, listener) {
    const listeners = this._listeners;
    if (listeners[type] === undefined)
      listeners[type] = [];
    if (listeners[type].indexOf(listener) === -1)
      listeners[type].push(listener);
    return this;
  }
  removeEventListener(type, listener) {
    const listenerArray = this._listeners[type];
    if (listenerArray !== undefined) {
      const index = listenerArray.indexOf(listener);
      if (index !== -1)
        listenerArray.splice(index, 1);
    }
    return this;
  }
  dispatchEvent(event) {
    const listenerArray = this._listeners[event.type];
    if (listenerArray !== undefined) {
      const array = listenerArray.slice(0);
      for (let i = 0, l = array.length;i < l; i++)
        array[i].call(this, event);
    }
    return this;
  }
  dispose() {
    for (const key in this._listeners)
      delete this._listeners[key];
  }
};
var GraphEdge = class {
  _disposed = false;
  _name;
  _parent;
  _child;
  _attributes;
  constructor(_name, _parent, _child, _attributes = {}) {
    this._name = _name;
    this._parent = _parent;
    this._child = _child;
    this._attributes = _attributes;
    if (!_parent.isOnGraph(_child))
      throw new Error("Cannot connect disconnected graphs.");
  }
  getName() {
    return this._name;
  }
  getParent() {
    return this._parent;
  }
  getChild() {
    return this._child;
  }
  setChild(child) {
    this._child = child;
    return this;
  }
  getAttributes() {
    return this._attributes;
  }
  dispose() {
    if (this._disposed)
      return;
    this._parent._destroyRef(this);
    this._disposed = true;
  }
  isDisposed() {
    return this._disposed;
  }
};
var Graph = class extends EventDispatcher {
  _emptySet = /* @__PURE__ */ new Set;
  _edges = /* @__PURE__ */ new Set;
  _parentEdges = /* @__PURE__ */ new Map;
  _childEdges = /* @__PURE__ */ new Map;
  listEdges() {
    return Array.from(this._edges);
  }
  listParentEdges(node) {
    return Array.from(this._childEdges.get(node) || this._emptySet);
  }
  listParents(node) {
    const parentSet = /* @__PURE__ */ new Set;
    for (const edge of this.listParentEdges(node))
      parentSet.add(edge.getParent());
    return Array.from(parentSet);
  }
  listChildEdges(node) {
    return Array.from(this._parentEdges.get(node) || this._emptySet);
  }
  listChildren(node) {
    const childSet = /* @__PURE__ */ new Set;
    for (const edge of this.listChildEdges(node))
      childSet.add(edge.getChild());
    return Array.from(childSet);
  }
  disconnectParents(node, filter) {
    for (const edge of this.listParentEdges(node))
      if (!filter || filter(edge.getParent()))
        edge.dispose();
    return this;
  }
  _createEdge(name, a, b, attributes) {
    const edge = new GraphEdge(name, a, b, attributes);
    this._edges.add(edge);
    const parent = edge.getParent();
    if (!this._parentEdges.has(parent))
      this._parentEdges.set(parent, /* @__PURE__ */ new Set);
    this._parentEdges.get(parent).add(edge);
    const child = edge.getChild();
    if (!this._childEdges.has(child))
      this._childEdges.set(child, /* @__PURE__ */ new Set);
    this._childEdges.get(child).add(edge);
    return edge;
  }
  _destroyEdge(edge) {
    this._edges.delete(edge);
    this._parentEdges.get(edge.getParent()).delete(edge);
    this._childEdges.get(edge.getChild()).delete(edge);
    return this;
  }
};
var RefList = class {
  list = [];
  constructor(refs) {
    if (refs)
      for (const ref of refs)
        this.list.push(ref);
  }
  add(ref) {
    this.list.push(ref);
  }
  remove(ref) {
    const index = this.list.indexOf(ref);
    if (index >= 0)
      this.list.splice(index, 1);
  }
  removeChild(child) {
    const refs = [];
    for (const ref of this.list)
      if (ref.getChild() === child)
        refs.push(ref);
    for (const ref of refs)
      this.remove(ref);
    return refs;
  }
  listRefsByChild(child) {
    const refs = [];
    for (const ref of this.list)
      if (ref.getChild() === child)
        refs.push(ref);
    return refs;
  }
  values() {
    return this.list;
  }
};
var RefSet = class {
  set = /* @__PURE__ */ new Set;
  map = /* @__PURE__ */ new Map;
  constructor(refs) {
    if (refs)
      for (const ref of refs)
        this.add(ref);
  }
  add(ref) {
    const child = ref.getChild();
    this.removeChild(child);
    this.set.add(ref);
    this.map.set(child, ref);
  }
  remove(ref) {
    this.set.delete(ref);
    this.map.delete(ref.getChild());
  }
  removeChild(child) {
    const ref = this.map.get(child) || null;
    if (ref)
      this.remove(ref);
    return ref;
  }
  getRefByChild(child) {
    return this.map.get(child) || null;
  }
  values() {
    return Array.from(this.set);
  }
};
var RefMap = class {
  map = {};
  constructor(map) {
    if (map)
      Object.assign(this.map, map);
  }
  set(key, child) {
    this.map[key] = child;
  }
  delete(key) {
    delete this.map[key];
  }
  get(key) {
    return this.map[key] || null;
  }
  keys() {
    return Object.keys(this.map);
  }
  values() {
    return Object.values(this.map);
  }
};
var $attributes = /* @__PURE__ */ Symbol("attributes");
var $immutableKeys = /* @__PURE__ */ Symbol("immutableKeys");
var GraphNode = class GraphNode2 extends EventDispatcher {
  _disposed = false;
  graph;
  [$attributes];
  [$immutableKeys];
  constructor(graph) {
    super();
    this.graph = graph;
    this[$immutableKeys] = /* @__PURE__ */ new Set;
    this[$attributes] = this._createAttributes();
  }
  getDefaults() {
    return {};
  }
  _createAttributes() {
    const defaultAttributes = this.getDefaults();
    const attributes = {};
    for (const key in defaultAttributes) {
      const value = defaultAttributes[key];
      if (value instanceof GraphNode2) {
        const ref = this.graph._createEdge(key, this, value);
        this[$immutableKeys].add(key);
        attributes[key] = ref;
      } else
        attributes[key] = value;
    }
    return attributes;
  }
  isOnGraph(other) {
    return this.graph === other.graph;
  }
  isDisposed() {
    return this._disposed;
  }
  dispose() {
    if (this._disposed)
      return;
    this.graph.listChildEdges(this).forEach((edge) => edge.dispose());
    this.graph.disconnectParents(this);
    this._disposed = true;
    this.dispatchEvent({ type: "dispose" });
  }
  detach() {
    this.graph.disconnectParents(this);
    return this;
  }
  swap(prevValue, nextValue) {
    for (const attribute in this[$attributes]) {
      const value = this[$attributes][attribute];
      if (value instanceof GraphEdge) {
        const ref = value;
        if (ref.getChild() === prevValue)
          this.setRef(attribute, nextValue, ref.getAttributes());
      } else if (value instanceof RefList)
        for (const ref of value.listRefsByChild(prevValue)) {
          const refAttributes = ref.getAttributes();
          this.removeRef(attribute, prevValue);
          this.addRef(attribute, nextValue, refAttributes);
        }
      else if (value instanceof RefSet) {
        const ref = value.getRefByChild(prevValue);
        if (ref) {
          const refAttributes = ref.getAttributes();
          this.removeRef(attribute, prevValue);
          this.addRef(attribute, nextValue, refAttributes);
        }
      } else if (value instanceof RefMap)
        for (const key of value.keys()) {
          const ref = value.get(key);
          if (ref.getChild() === prevValue)
            this.setRefMap(attribute, key, nextValue, ref.getAttributes());
        }
    }
    return this;
  }
  get(attribute) {
    return this[$attributes][attribute];
  }
  set(attribute, value) {
    this[$attributes][attribute] = value;
    return this.dispatchEvent({
      type: "change",
      attribute
    });
  }
  getRef(attribute) {
    const ref = this[$attributes][attribute];
    return ref ? ref.getChild() : null;
  }
  setRef(attribute, value, attributes) {
    if (this[$immutableKeys].has(attribute))
      throw new Error(`Cannot overwrite immutable attribute, "${attribute}".`);
    const prevRef = this[$attributes][attribute];
    if (prevRef)
      prevRef.dispose();
    if (!value)
      return this;
    const ref = this.graph._createEdge(attribute, this, value, attributes);
    this[$attributes][attribute] = ref;
    return this.dispatchEvent({
      type: "change",
      attribute
    });
  }
  listRefs(attribute) {
    return this.assertRefList(attribute).values().map((ref) => ref.getChild());
  }
  addRef(attribute, value, attributes) {
    const ref = this.graph._createEdge(attribute, this, value, attributes);
    this.assertRefList(attribute).add(ref);
    return this.dispatchEvent({
      type: "change",
      attribute
    });
  }
  removeRef(attribute, value) {
    const refs = this.assertRefList(attribute);
    if (refs instanceof RefList)
      for (const ref of refs.listRefsByChild(value))
        ref.dispose();
    else {
      const ref = refs.getRefByChild(value);
      if (ref)
        ref.dispose();
    }
    return this;
  }
  assertRefList(attribute) {
    const refs = this[$attributes][attribute];
    if (refs instanceof RefList || refs instanceof RefSet)
      return refs;
    throw new Error(`Expected RefList or RefSet for attribute "${attribute}"`);
  }
  listRefMapKeys(attribute) {
    return this.assertRefMap(attribute).keys();
  }
  listRefMapValues(attribute) {
    return this.assertRefMap(attribute).values().map((ref) => ref.getChild());
  }
  getRefMap(attribute, key) {
    const ref = this.assertRefMap(attribute).get(key);
    return ref ? ref.getChild() : null;
  }
  setRefMap(attribute, key, value, metadata) {
    const refMap = this.assertRefMap(attribute);
    const prevRef = refMap.get(key);
    if (prevRef)
      prevRef.dispose();
    if (!value)
      return this;
    metadata = Object.assign(metadata || {}, { key });
    const ref = this.graph._createEdge(attribute, this, value, {
      ...metadata,
      key
    });
    refMap.set(key, ref);
    return this.dispatchEvent({
      type: "change",
      attribute,
      key
    });
  }
  assertRefMap(attribute) {
    const map = this[$attributes][attribute];
    if (map instanceof RefMap)
      return map;
    throw new Error(`Expected RefMap for attribute "${attribute}"`);
  }
  dispatchEvent(event) {
    super.dispatchEvent({
      ...event,
      target: this
    });
    this.graph.dispatchEvent({
      ...event,
      target: this,
      type: `node:${event.type}`
    });
    return this;
  }
  _destroyRef(ref) {
    const attribute = ref.getName();
    if (this[$attributes][attribute] === ref) {
      this[$attributes][attribute] = null;
      if (this[$immutableKeys].has(attribute))
        ref.getChild().dispose();
    } else if (this[$attributes][attribute] instanceof RefList)
      this[$attributes][attribute].remove(ref);
    else if (this[$attributes][attribute] instanceof RefSet)
      this[$attributes][attribute].remove(ref);
    else if (this[$attributes][attribute] instanceof RefMap) {
      const refMap = this[$attributes][attribute];
      for (const key of refMap.keys())
        if (refMap.get(key) === ref)
          refMap.delete(key);
    } else
      return;
    this.graph._destroyEdge(ref);
    this.dispatchEvent({
      type: "change",
      attribute
    });
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = { $attributes: null, $immutableKeys: null, EventDispatcher: null, Graph: null, GraphEdge: null, GraphNode: null, RefList: null, RefMap: null, RefSet: null });

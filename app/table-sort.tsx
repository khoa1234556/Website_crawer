'use client';
import { useState } from 'react';
import { sortRows } from '../lib/table-sort.mjs';

export type SortState={column:string;direction:'asc'|'desc'};
export function useTableSort<T>(rows:T[],getValue:(row:T,column:string)=>string|number|null|undefined){
  const [sort,setSort]=useState<SortState|null>(null);
  function change(column:string){setSort(previous=>({column,direction:previous?.column===column && previous.direction==='asc'?'desc':'asc'}));}
  return {sort,change,rows:sort?sortRows(rows,(row:T)=>getValue(row,sort.column),sort.direction) as T[]:rows};
}
export function SortHeader({column,label,sort,onSort}:{column:string;label:string;sort:SortState|null;onSort:(column:string)=>void}){
  const active=sort?.column===column;
  return <th scope="col" aria-sort={active?(sort.direction==='asc'?'ascending':'descending'):'none'}><button type="button" className="source-sort-button" onClick={()=>onSort(column)} title={`Sắp xếp ${label}`}>{label} <span aria-hidden="true">{active?(sort.direction==='asc'?'↑':'↓'):'↕'}</span></button></th>;
}

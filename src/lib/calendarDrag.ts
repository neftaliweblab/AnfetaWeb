import {scheduleAtDrop} from '../services/activityPermissions';
import type {NotionCalendarActivity} from '@/types/anfeta';
export function calendarDropSchedule(
  activity:NotionCalendarActivity,
  date:string,
  input:{clientY:number;canvasTop:number;offsetY:number;pixelsPerHour:number;gridInterval?:number;canvasHeight?:number;totalHours?:number}
){
  if(!Number.isFinite(input.pixelsPerHour)||input.pixelsPerHour<=0||![input.clientY,input.canvasTop,input.offsetY].every(Number.isFinite))throw Error('No se pudo calcular el horario del movimiento.');
  const effectivePixelsPerHour =
    Number.isFinite(input.canvasHeight) && (input.canvasHeight as number) > 0 && Number.isFinite(input.totalHours) && (input.totalHours as number) > 0
      ? (input.canvasHeight as number) / (input.totalHours as number)
      : input.pixelsPerHour;
  const y=Math.max(0,input.clientY-input.canvasTop-Math.max(0,input.offsetY));
  return scheduleAtDrop(activity,date,(y/effectivePixelsPerHour)*60,input.gridInterval??15);
}
export function calendarSaveError(data:any,status?:number){
  return Object.assign(new Error(data?.error||'Notion no confirmó el guardado.'),{
    code:data?.code,
    status,
    conflictTitle:data?.conflictTitle,
    suggestedSlot:data?.suggestedSlot,
    retryAfterSeconds:data?.retryAfterSeconds,
  });
}

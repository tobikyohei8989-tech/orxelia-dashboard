import {endpoint} from './handler.ts'
Deno.serve(endpoint('webhook'))

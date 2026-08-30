function createColdChainSimulinkModel()
% createColdChainSimulinkModel
% Programmatically generates 'ColdChainThermalModel.slx' in Simulink
% with physical energy balance, hysteresis thermostat, and DS18B20 sensor model.

    modelName = 'ColdChainThermalModel';
    
    % Close if already open without saving
    if bdIsLoaded(modelName)
        close_system(modelName, 0);
    end
    
    % Create new system
    new_system(modelName);
    open_system(modelName);
    
    % -------------------------------------------------------------
    % Subsystem: ScenarioInputs
    % -------------------------------------------------------------
    add_block('simulink/Sources/Constant', [modelName '/T_amb_const'], ...
        'Value', '25.0', 'Position', [50, 60, 100, 90]);
    add_block('simulink/Sources/Constant', [modelName '/power_const'], ...
        'Value', '1', 'Position', [50, 130, 100, 160]);
    add_block('simulink/Sources/Constant', [modelName '/door_const'], ...
        'Value', '0', 'Position', [50, 200, 100, 230]);
    add_block('simulink/Sources/Constant', [modelName '/comp_health_const'], ...
        'Value', '1', 'Position', [50, 270, 100, 300]);
        
    % -------------------------------------------------------------
    % Physical Constants & MATLAB Function: ThermalPlant
    % -------------------------------------------------------------
    matlabFcnCode = [ ...
        'function [T_int_dot, cooling_active] = fcn(T_int, T_amb, pwr, door, comp_hlth)\n' ...
        '%% Physical Parameters\n' ...
        'persistent comp_on;\n' ...
        'if isempty(comp_on), comp_on = false; end\n\n' ...
        'C_thermal  = 18000;   %% [J/C]\n' ...
        'R_ins      = 0.25;    %% [C/W]\n' ...
        'R_door     = 0.025;   %% [C/W]\n' ...
        'Q_max_cool = 140;     %% [W]\n' ...
        'T_upper    = 5.0;     %% [C] Turn-ON\n' ...
        'T_lower    = 3.0;     %% [C] Turn-OFF\n\n' ...
        '%% Hysteresis Thermostat\n' ...
        'if ~comp_on && T_int >= T_upper\n' ...
        '    comp_on = true;\n' ...
        'elseif comp_on && T_int <= T_lower\n' ...
        '    comp_on = false;\n' ...
        'end\n\n' ...
        'cooling_active = double(comp_on && (pwr > 0.5) && (comp_hlth > 0.5));\n\n' ...
        '%% Heat Transfer Balance\n' ...
        'Q_leak = (T_amb - T_int) / R_ins;\n' ...
        'Q_door = (door > 0.5) * (T_amb - T_int) / R_door;\n' ...
        'cop_eff = max(0.5, 1.0 - 0.008 * (T_amb - 25.0));\n' ...
        'Q_cool = cooling_active * Q_max_cool * cop_eff;\n\n' ...
        'Q_net = Q_leak + Q_door - Q_cool;\n' ...
        'T_int_dot = Q_net / C_thermal;\n' ...
        'end\n'];

    blockPath = [modelName '/Thermal_Plant_and_Thermostat'];
    add_block('simulink/User-Defined Functions/MATLAB Function', blockPath, ...
        'Position', [220, 100, 400, 240]);
    
    % Inject MATLAB code into the block
    sf = sfroot;
    chart = sf.find('Path', blockPath, '-isa', 'Stateflow.EMChart');
    chart.Script = sprintf(matlabFcnCode);
    
    % Integrator for T_int
    add_block('simulink/Continuous/Integrator', [modelName '/Integrator_Tint'], ...
        'InitialCondition', '4.2', 'Position', [460, 120, 500, 160]);

    % -------------------------------------------------------------
    % Virtual DS18B20 Sensor Model
    % -------------------------------------------------------------
    % Probe Lag: 1 / (10s + 1)
    add_block('simulink/Continuous/Transfer Fcn', [modelName '/Sensor_Probe_Lag'], ...
        'Numerator', '[1]', 'Denominator', '[10 1]', 'Position', [560, 120, 640, 160]);
    
    % Gaussian Noise
    add_block('simulink/Sources/Random Number', [modelName '/Sensor_Noise'], ...
        'Variance', '0.0009', 'SampleTime', '1', 'Position', [580, 200, 620, 230]);
    
    % Sum Noise
    add_block('simulink/Math Operations/Sum', [modelName '/Sum_Noise'], ...
        'Inputs', '++', 'Position', [680, 130, 705, 170]);
        
    % 12-bit Quantizer (0.0625 C)
    add_block('simulink/Discontinuities/Quantizer', [modelName '/DS18B20_12Bit_Quantizer'], ...
        'QuantizationInterval', '0.0625', 'Position', [740, 130, 790, 170]);

    % -------------------------------------------------------------
    % Sinks / Scopes & To Workspace
    % -------------------------------------------------------------
    add_block('simulink/Sinks/Scope', [modelName '/Scope_Telemetry'], ...
        'NumInputPorts', '4', 'Position', [870, 80, 920, 240]);
        
    add_block('simulink/Sinks/To Workspace', [modelName '/ToWorkspace_T_ds18b20'], ...
        'VariableName', 'sim_T_ds18b20', 'SaveFormat', 'Timeseries', 'Position', [870, 270, 940, 300]);

    % -------------------------------------------------------------
    % Wiring / Lines
    % -------------------------------------------------------------
    % Feedback T_int into Thermal Plant
    add_line(modelName, 'Integrator_Tint/1', 'Thermal_Plant_and_Thermostat/1', 'autorouting', 'on');
    add_line(modelName, 'T_amb_const/1', 'Thermal_Plant_and_Thermostat/2', 'autorouting', 'on');
    add_line(modelName, 'power_const/1', 'Thermal_Plant_and_Thermostat/3', 'autorouting', 'on');
    add_line(modelName, 'door_const/1', 'Thermal_Plant_and_Thermostat/4', 'autorouting', 'on');
    add_line(modelName, 'comp_health_const/1', 'Thermal_Plant_and_Thermostat/5', 'autorouting', 'on');
    
    add_line(modelName, 'Thermal_Plant_and_Thermostat/1', 'Integrator_Tint/1', 'autorouting', 'on');
    
    % Sensor wiring
    add_line(modelName, 'Integrator_Tint/1', 'Sensor_Probe_Lag/1', 'autorouting', 'on');
    add_line(modelName, 'Sensor_Probe_Lag/1', 'Sum_Noise/1', 'autorouting', 'on');
    add_line(modelName, 'Sensor_Noise/1', 'Sum_Noise/2', 'autorouting', 'on');
    add_line(modelName, 'Sum_Noise/1', 'DS18B20_12Bit_Quantizer/1', 'autorouting', 'on');
    
    % Scope & Workspace wiring
    add_line(modelName, 'DS18B20_12Bit_Quantizer/1', 'Scope_Telemetry/1', 'autorouting', 'on');
    add_line(modelName, 'Integrator_Tint/1', 'Scope_Telemetry/2', 'autorouting', 'on');
    add_line(modelName, 'T_amb_const/1', 'Scope_Telemetry/3', 'autorouting', 'on');
    add_line(modelName, 'Thermal_Plant_and_Thermostat/2', 'Scope_Telemetry/4', 'autorouting', 'on');
    add_line(modelName, 'DS18B20_12Bit_Quantizer/1', 'ToWorkspace_T_ds18b20/1', 'autorouting', 'on');

    % Set simulation parameters
    set_param(modelName, 'StopTime', '7200');
    set_param(modelName, 'Solver', 'ode45');
    
    % Save model
    save_system(modelName, fullfile('c:\Users\aksha\Downloads\aegis_adc_research_papers\ColdChainAUC', [modelName '.slx']));
    close_system(modelName);
    fprintf('Successfully generated %s.slx\n', modelName);
end

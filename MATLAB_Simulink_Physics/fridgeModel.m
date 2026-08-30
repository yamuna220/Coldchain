function [t, T] = fridgeModel(outStart, outEnd, Tamb, tau, totalMin)
% First-order thermal response of a loaded fridge during a power cut.
%   outStart : minute when power outage starts
%   outEnd   : minute when power outage ends
%   Tamb     : ambient temperature in °C
%   tau      : thermal time constant in minutes
%   totalMin : total simulation time in minutes

    t = 0:1:totalMin;
    T = 4*ones(size(t));

    warm = t >= outStart & t < outEnd;
    T(warm) = Tamb + (4 - Tamb)*exp(-(t(warm) - outStart)/tau);

    Tpeak = T(find(warm, 1, 'last'));
    cool  = t >= outEnd;
    T(cool) = 4 + (Tpeak - 4)*exp(-(t(cool) - outEnd)/(tau/2));
end
